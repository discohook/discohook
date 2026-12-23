import {
  ButtonStyle,
  ComponentType,
  type APIButtonComponentWithCustomId,
  type APIButtonComponentWithSKUId,
  type APIButtonComponentWithURL,
  type APIMessage,
  type APISelectMenuComponent,
} from "discord-api-types/v10";
import { notInArray } from "drizzle-orm";
import { data as json } from "react-router";
import { Snowflake } from "tif-snowflake";
import { z } from "zod/v3";
import { getBucket } from "~/durable/rate-limits.server";
import { getUser } from "~/session.server";
import type {
  APIMenuActionItemComponentWithCustomId,
  APIMenuActionItemComponentWithURL,
  APIOverflowMenuComponent,
} from "~/types/QueryData";
import { WEBHOOK_TOKEN_RE } from "~/util/constants";
import {
  extractInteractiveComponents,
  getWebhook,
  getWebhookMessage,
  hasCustomId,
  isErrorData,
} from "~/util/discord";
import { jsonR, type ActionArgs } from "~/util/loader";
import {
  type APIOverflowMenuComponent,
  asOverflowMenu,
  getOverflowMenuId,
  isOverflowMenu,
  toStorableOverflowMenu,
} from "~/util/overflowMenu";
import { createREST } from "~/util/rest";
import { snowflakeAsString, zxParseJson, zxParseParams } from "~/util/zod";
import {
  and,
  autoRollbackTx,
  discordGuilds,
  discordMessageComponents,
  ensureComponentFlows,
  eq,
  getDb,
  inArray,
  launchComponentKV,
  messageLogEntries,
  sql,
  webhooks,
} from "../../store.server";

export const getComponentId = (
  component:
    | Pick<APIButtonComponentWithCustomId, "type" | "style" | "custom_id">
    | Pick<APIButtonComponentWithURL, "type" | "style" | "url">
    | Pick<APIButtonComponentWithSKUId, "type" | "style" | "sku_id">
    | Pick<APISelectMenuComponent, "type" | "custom_id">
    | Pick<
        APIMenuActionItemComponentWithCustomId,
        "type" | "style" | "custom_id"
      >
    | Pick<APIMenuActionItemComponentWithURL, "type" | "style" | "url">
    // for type safety in callers, we never use this
    | Pick<APIOverflowMenuComponent, "type">,
) => {
  if ("custom_id" in component) {
    if (/^p_\d+/.test(component.custom_id)) {
      return BigInt(component.custom_id.replace(/^p_/, ""));
    }
  }
  if (
    component.type === ComponentType.Button &&
    component.style === ButtonStyle.Link
  ) {
    let url: URL;
    try {
      url = new URL(component.url);
    } catch {
      return undefined;
    }
    const id = url.searchParams.get("dhc-id");
    if (id) {
      try {
        return BigInt(id);
      } catch {}
    }
  }
  return undefined;
};

// first second of 2015
const DISCORD_EPOCH = 1420070400000;

export const action = async ({ request, context, params }: ActionArgs) => {
  const { webhookId, webhookToken, messageId } = zxParseParams(params, {
    webhookId: snowflakeAsString().transform(String),
    webhookToken: z.string().regex(WEBHOOK_TOKEN_RE),
    messageId: snowflakeAsString().transform(String),
  });
  const { type, threadId } = await zxParseJson(request, {
    type: z.union([z.literal("send"), z.literal("edit"), z.literal("delete")]),
    threadId: snowflakeAsString().transform(String).optional(),
    // components: z
    //   .object({
    //     id: z.string().regex(/\d+/),
    //     // row: z.number().min(0).max(4),
    //     // col: z.number().min(0).max(4),
    //     flow: ZodFlow,
    //   })
    //   .array()
    //   .optional(),
  });
  const headers = await getBucket(request, context, "messageLog");

  const now = new Date();
  const messageIdSnowflake = Snowflake.parse(messageId, DISCORD_EPOCH);
  if (
    type === "send" &&
    // Allow 15 seconds to send the log request
    // This disallows people from logging any old message sent by a webhook
    // they have access to (and reduces our server's API calls in such cases)
    (now.getTime() - messageIdSnowflake.timestamp > 15000 ||
      // Don't allow future timestamps
      messageIdSnowflake.timestamp - now.getTime() > 0)
  ) {
    throw jsonR(
      { message: "Message is too old or the snowflake is invalid" },
      { status: 400, headers },
    );
  }

  const rest = createREST(context.env);
  const user = await getUser(request, context);

  let message: APIMessage | undefined;
  if (type === "delete") {
    // Make sure the user doesn't log that they deleted a message that still exists
    const deleted = await getWebhookMessage(
      webhookId,
      webhookToken,
      messageId,
      threadId,
      rest,
    );
    if (deleted.id) {
      throw jsonR(
        { message: "Message still exists" },
        { status: 400, headers },
      );
    }
  } else {
    message = await getWebhookMessage(
      webhookId,
      webhookToken,
      messageId,
      threadId,
      rest,
    );
    if (isErrorData(message)) {
      throw jsonR(message, { status: 404, headers });
    }
    // if (isComponentsV2(message)) {
    //   // We currently do not support logging these messages out of an abundance of caution
    //   throw jsonR(
    //     { message: "Message is not loggable" },
    //     { status: 400, headers },
    //   );
    // }
    if (type === "edit") {
      if (!message.edited_timestamp) {
        throw jsonR(
          { message: "Message has never been edited" },
          { status: 400, headers },
        );
      }
      if (
        now.getTime() - new Date(message.edited_timestamp).getTime() >
        15000
      ) {
        // Allow 15 seconds to send the log request
        // This disallows people from logging any old message sent by a webhook
        // they have access to (and reduces our server's API calls in such cases)
        throw jsonR(
          { message: "Message was edited too long ago" },
          { status: 400, headers },
        );
      }
    }
  }

  const db = getDb(context.env.HYPERDRIVE);
  if (type === "send" || type === "delete") {
    const entry = await db.query.messageLogEntries.findFirst({
      where: (messageLogEntries, { eq, and }) =>
        and(
          eq(messageLogEntries.type, type),
          eq(messageLogEntries.messageId, messageId),
        ),
      columns: {
        id: true,
        webhookId: true,
        channelId: true,
        messageId: true,
      },
    });
    // If it's a duplicate, assume race condition and
    // return the same record instead of erroring
    if (entry) {
      return json(entry, { headers });
    }
  }

  let entryWebhook = await db.query.webhooks.findFirst({
    where: (webhooks, { eq, and }) =>
      and(eq(webhooks.id, webhookId), eq(webhooks.platform, "discord")),
    columns: { id: true, discordGuildId: true, channelId: true },
  });

  let guildId = entryWebhook?.discordGuildId;
  if (!entryWebhook) {
    const webhook = await getWebhook(webhookId, webhookToken, rest);
    if (isErrorData(webhook)) {
      throw jsonR(webhook, 404);
    }
    if (!webhook.channel_id) {
      throw jsonR({ message: "Webhook has no channel_id" }, 400);
    }

    if (webhook.guild_id) {
      guildId = BigInt(webhook.guild_id);
    }

    entryWebhook = (
      await db
        .insert(webhooks)
        .values({
          platform: "discord",
          id: webhookId,
          name: webhook.name ?? "",
          avatar: webhook.avatar,
          channelId: webhook.channel_id,
          discordGuildId: guildId,
        })
        .onConflictDoUpdate({
          target: [webhooks.platform, webhooks.id],
          set: {
            name: webhook.name ?? undefined,
            avatar: webhook.avatar,
            channelId: webhook.channel_id,
            discordGuildId: guildId,
          },
        })
        .returning({
          id: webhooks.id,
          discordGuildId: webhooks.discordGuildId,
          channelId: webhooks.channelId,
        })
    )[0];
  }

  // deleted message or no components
  if (!message || !message.components || message.components.length === 0) {
    await db
      .delete(discordMessageComponents)
      .where(eq(discordMessageComponents.messageId, BigInt(messageId)));
  } else {
    const storableComponents = extractInteractiveComponents(message.components);
    const componentIds = storableComponents
      .map(getComponentId)
      .filter((id): id is bigint => id !== undefined);

    const createdComponents = await db.transaction(
      autoRollbackTx(async (tx) => {
        const stored =
          componentIds.length !== 0
            ? await tx.query.discordMessageComponents.findMany({
                where: inArray(discordMessageComponents.id, componentIds),
                columns: { id: true, data: true, createdById: true },
                with: {
                  componentsToFlows: {
                    columns: {},
                    with: {
                      flow: { with: { actions: { columns: { data: true } } } },
                    },
                  },
                  createdBy: { columns: { discordId: true } },
                },
              })
            : [];

        // Delete all components stored for this message that weren't found in
        // the new message data. If there are no components, delete all stored
        // components for the message.
        await tx.delete(discordMessageComponents).where(
          and(
            eq(discordMessageComponents.messageId, BigInt(message.id)),
            // drizzle throws when using (not)inArray with an empty array
            componentIds.length === 0
              ? sql`true`
              : notInArray(discordMessageComponents.id, componentIds),
          ),
        );
        for (const component of stored) {
          await ensureComponentFlows(component, tx);
        }

        const values: (typeof discordMessageComponents.$inferInsert)[] =
          storableComponents.flatMap((component) => {
            // const id = String(getComponentId(component));
            const menu = asOverflowMenu(component);
            const match = menu
              ? // Menus don't have a custom ID on Discord, only their items do
                stored.find((c) => c.id === getOverflowMenuId(menu))
              : "custom_id" in component
                ? stored.find((c) => component.custom_id === `p_${c.id}`)
                : undefined;

            // DraftComponent
            let data:
              | (typeof discordMessageComponents.$inferInsert)["data"]
              | undefined;
            switch (component.type) {
              case ComponentType.Button: {
                if (hasCustomId(component)) {
                  const { custom_id: _, ...c } = component;
                  if (c.type === ComponentType.Button) {
                    data = {
                      ...c,
                      type: ComponentType.Button,
                      flow:
                        match && "flow" in match.data
                          ? match.data.flow
                          : // New (unstored) component; assign it a new flow
                            { actions: [] },
                    };
                  }
                } else {
                  data = component;
                }
                break;
              }
              case ComponentType.StringSelect: {
                const { custom_id: _, ...c } = component;
                data = {
                  ...c,
                  // Force max 1 value until we support otherwise
                  // I want to make it so selects with >1 max_values share one
                  // flow for all options, like with autofill selects. And also
                  // a way to tell which values have been selected - `{values[n]}`?
                  minValues: 1,
                  maxValues: 1,
                  // minValues: component.min_values,
                  // maxValues: component.max_values,
                  flows: match && "flows" in match.data ? match.data.flows : {},
                };
                break;
              }
              case ComponentType.UserSelect:
              case ComponentType.RoleSelect:
              case ComponentType.MentionableSelect:
              case ComponentType.ChannelSelect: {
                const { custom_id: _, ...c } = component;
                data = {
                  ...c,
                  // See above
                  minValues: 1,
                  maxValues: 1,
                  flow:
                    match && "flow" in match.data
                      ? match.data.flow
                      : { actions: [] },
                };
                break;
              }
              default:
                if (menu) {
                  data = toStorableOverflowMenu({
                    groups: menu.groups,
                    flows:
                      match && "flows" in match.data ? match.data.flows : {},
                  });
                }
                break;
            }
            // Shouldn't happen
            if (!data) {
              console.error("Unsupported component type");
              return [];
            }

            return [
              {
                id: match?.id,
                type: component.type,
                data,
                draft: false,
                createdById: match?.createdById ?? user?.id,
                updatedById: user?.id,
                guildId,
                messageId: BigInt(message.id),
                channelId: BigInt(message.channel_id),
              },
            ];
          });
        const created =
          values.length === 0
            ? []
            : await tx
                .insert(discordMessageComponents)
                .values(values)
                .onConflictDoUpdate({
                  target: discordMessageComponents.id,
                  set: {
                    type: sql`excluded.type`,
                    data: sql`excluded.data`,
                    draft: sql`excluded.draft`,
                    createdById: sql`excluded."createdById"`,
                    updatedById: sql`excluded."updatedById"`,
                    updatedAt: sql`excluded."updatedAt"`,
                    guildId: sql`excluded."guildId"`,
                    channelId: sql`excluded."channelId"`,
                    messageId: sql`excluded."messageId"`,
                  },
                })
                .returning({
                  id: discordMessageComponents.id,
                  messageId: discordMessageComponents.messageId,
                  data: discordMessageComponents.data,
                });
        return created.map((c) => {
          const fromStored = stored.find((comp) => comp.id === c.id);
          return {
            ...c,
            createdBy: fromStored?.createdBy,
            updatedBy: user,
          };
        });
      }),
    );
    // I want to do this in the background (ctx.waitUntil) but I had issues
    // the last time I tried with this Remix project. TODO: Try again after
    // upgrading to vite?
    for (const created of createdComponents) {
      if (
        created.messageId &&
        (created.data.type !== ComponentType.Button ||
          (created.data.style !== ButtonStyle.Link &&
            created.data.style !== ButtonStyle.Premium))
      ) {
        // TODO: Now that we're using redis we probably could do a bulk upsert
        // using a script like we do for member sessions
        await launchComponentKV(context.env, {
          componentId: created.id,
          data: created.data,
          createdById: created.createdBy?.discordId?.toString(),
          updatedById: created.updatedBy?.discordId?.toString(),
        });
      }
    }
  }

  const entry = await db.transaction(
    autoRollbackTx(async (tx) => {
      // Ensure the guild exists for the relationship in messageLogEntries.
      // Users who are the victim of webhook URL leakage (whereafter the attacker
      // happens to use Discohook to abuse the URL) would probably not like
      // to see that there are no logs just because they had never personally
      // logged into the site before -- which is why we do this instead of just
      // not creating the log. It's trivial to delete everything here upon request.
      if (guildId) {
        await tx
          .insert(discordGuilds)
          .values({ id: guildId })
          .onConflictDoNothing();
      }
      return (
        await tx
          .insert(messageLogEntries)
          .values({
            webhookId,
            type,
            discordGuildId: guildId,
            // How crucial is an accurate message ID? This could definitely be
            // fabricated when creating `delete` logs
            messageId: message?.id ?? messageId,
            channelId: message?.channel_id ?? entryWebhook.channelId,
            threadId,
            userId: user?.id,
            // Not really a reliable check but it doesn't matter.
            // We might want to remove this entirely
            notifiedEveryoneHere: message
              ? message.mention_everyone || message.content.includes("@here")
              : undefined,
            embedCount: message ? message.embeds.length : undefined,
            hasContent: message ? !!message.content : undefined,
          })
          .returning({
            id: messageLogEntries.id,
            webhookId: messageLogEntries.webhookId,
            channelId: messageLogEntries.channelId,
            messageId: messageLogEntries.messageId,
          })
      )[0];
    }),
  );

  return json({ ...entry, webhook: entryWebhook }, { headers });
};
