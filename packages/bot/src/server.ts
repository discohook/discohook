import { ActionRowBuilder, ButtonBuilder } from "@discordjs/builders";
import {
  type APIActionRowComponent,
  type APIApplicationCommandInteractionDataOption,
  type APIComponentInMessageActionRow,
  type APIInteraction,
  type APIMessageComponentInteraction,
  type APIMessageStringSelectInteractionData,
  ApplicationCommandOptionType,
  ApplicationCommandType,
  ApplicationIntegrationType,
  ButtonStyle,
  ComponentType,
  GatewayDispatchEvents,
  InteractionResponseType,
  InteractionType,
  MessageFlags,
  RESTJSONErrorCodes,
} from "discord-api-types/v10";
import { PermissionFlags, PermissionsBitField } from "discord-bitflag";
import { isValidRequest, PlatformAlgorithm } from "discord-verify";
import { eq } from "drizzle-orm";
import i18next from "i18next";
import { type IRequest, Router } from "itty-router";
import { jwtVerify } from "jose";
import {
  autoRollbackTx,
  discordMessageComponents,
  type DraftFlow,
  ensureComponentFlows,
  getchTriggerGuild,
  getDb,
  getRedis,
  type HotComponent,
  launchComponentKV,
  MenuActionItemComponentType,
  OverflowMenuComponentType,
  type TriggerKVGuild,
  upsertDiscordUser,
} from "store";
import { Snowflake } from "tif-snowflake";
import { type AppCommandCallbackT, appCommands, respond } from "./commands.js";
import { migrateLegacyButtons } from "./commands/components/migrate.js";
import { getFlowDiagnosticEmbed, promiseTimeout } from "./commands/triggers.js";
import {
  type ComponentCallbackT,
  type ComponentRoutingId,
  componentStore,
  type MinimumKVComponentState,
  type ModalRoutingId,
  modalStore,
} from "./components.js";
import { getErrorMessage } from "./errors.js";
import {
  gatewayEventNameToCallback,
  webhookEventNameToCallback,
} from "./events.js";
import {
  executeFlow,
  type FlowResult,
  getResponsibleUser,
  type LiveVariables,
  resumeFlowFromBouncer,
} from "./flows/flows.js";
import { FlowLogger } from "./flows/logger.js";
import { InteractionContext } from "./interactions.js";
import type { Env } from "./types/env.js";
import {
  type APIWebhookEvent,
  WebhookEventType,
} from "./types/webhook-events.js";
import {
  getComponentId,
  getMenuItemKey,
  parseAutoComponentId,
} from "./util/components.js";
import { isDiscordError } from "./util/error.js";
import { color } from "./util/meta.js";
import { createREST } from "./util/rest.js";
import { sleep } from "./util/sleep.js";
import { sortRoles } from "./util/user.js";

// durable objects
export { EmojiManager } from "./emojis.js";

const resources = {
  en: { translation: require("./i18n/en.json") },
  "en-GB": { translation: require("./i18n/en-GB.json") },
  fr: { translation: require("./i18n/fr.json") },
  nl: { translation: require("./i18n/nl.json") },
  it: { translation: require("./i18n/it.json") },
  "zh-CN": { translation: require("./i18n/zh-CN.json") },
};

const router = Router();

router.get("/", (_, env: Env) => {
  return new Response(`👋 ${env.DISCORD_APPLICATION_ID}`);
});

const bannedUserIds = ["1201838301674479672"];

const handleInteraction = async (
  request: IRequest,
  env: Env,
  eCtx: ExecutionContext,
) => {
  const { isValid, body: interaction } =
    await server.verifyDiscordRequest<APIInteraction>(request, env);
  if (!isValid || !interaction) {
    return new Response("Bad request signature.", { status: 401 });
  }

  const rest = createREST(env);

  if (interaction.type === InteractionType.Ping) {
    return respond({ type: InteractionResponseType.Pong });
  }

  if (interaction.user && bannedUserIds.includes(interaction.user.id)) {
    return respond({ error: "Forbidden" });
  }

  i18next.init({
    lng: "en",
    fallbackLng: "en",
    resources,
    // These are all plaintext strings passed to Discord (or another service that sanitizes afterward)
    interpolation: { escapeValue: false },
  });

  if (
    interaction.type === InteractionType.ApplicationCommand ||
    interaction.type === InteractionType.ApplicationCommandAutocomplete
  ) {
    let qualifiedOptions = "";
    if (interaction.data.type === ApplicationCommandType.ChatInput) {
      const appendOption = (
        option: APIApplicationCommandInteractionDataOption,
      ) => {
        if (option.type === ApplicationCommandOptionType.SubcommandGroup) {
          qualifiedOptions += ` ${option.name}`;
          for (const opt of option.options) {
            appendOption(opt);
          }
        } else if (option.type === ApplicationCommandOptionType.Subcommand) {
          qualifiedOptions += ` ${option.name}`;
        }
      };
      for (const option of interaction.data.options ?? []) {
        appendOption(option);
      }
    }

    const commandData =
      appCommands[interaction.data.type][interaction.data.name.toLowerCase()];
    if (!commandData) {
      return respond({ error: "Unknown command" });
    }

    if (interaction.type === InteractionType.ApplicationCommand) {
      const handler = commandData.handlers[qualifiedOptions.trim() || "BASE"];
      if (!handler) {
        return respond({ error: "Cannot handle this command" });
      }

      const ctx = new InteractionContext(rest, interaction, env);
      try {
        const response = await (handler as AppCommandCallbackT<APIInteraction>)(
          ctx,
        );
        if (Array.isArray(response)) {
          eCtx.waitUntil(response[1]());
          return respond(response[0]);
        } else {
          return respond(response);
        }
      } catch (e) {
        if (isDiscordError(e)) {
          const errorResponse = getErrorMessage(ctx, e.rawError);
          if (errorResponse) {
            return respond(errorResponse);
          }
        } else {
          console.error(e);
        }
        return respond({
          error: "You've found a super unlucky error. Try again later!",
          status: 500,
        });
      }
    } else {
      const noChoices = respond({
        type: InteractionResponseType.ApplicationCommandAutocompleteResult,
        data: { choices: [] },
      });

      if (!commandData.autocompleteHandlers) return noChoices;
      const handler =
        commandData.autocompleteHandlers[qualifiedOptions.trim() || "BASE"];
      if (!handler) return noChoices;

      const ctx = new InteractionContext(rest, interaction, env);
      try {
        const response = await handler(ctx);
        return respond({
          // Normally I wouldn't truncate data at this level but this just
          // makes it a lot easier if the limit is changed in the future,
          // and there's hardly a reason I would *want* to go over the limit
          // in a callback
          type: InteractionResponseType.ApplicationCommandAutocompleteResult,
          data: { choices: response.slice(0, 25) },
        });
      } catch (e) {
        console.error(e);
      }
      return noChoices;
    }
  } else if (interaction.type === InteractionType.MessageComponent) {
    const { custom_id: customId_, component_type: type } = interaction.data;
    const DEBUG = customId_.startsWith("DBG_");
    const customId = customId_.replace(/^DBG_/, "");

    if (customId.startsWith("t_")) {
      const state = await env.KV.get<MinimumKVComponentState>(
        `component-${type}-${customId}`,
        "json",
      );
      if (!state) {
        return respond({ error: "Unknown component" });
      }

      const handler = componentStore[
        state.componentRoutingId as ComponentRoutingId
      ] as ComponentCallbackT<APIMessageComponentInteraction>;
      if (!handler) {
        return respond({ error: "Unknown routing ID" });
      }

      const ctx = new InteractionContext(rest, interaction, env, state);
      try {
        const response = await handler(ctx);
        if (state.componentOnce) {
          try {
            await env.KV.delete(`component-${type}-${customId}`);
          } catch {}
        }
        if (Array.isArray(response)) {
          eCtx.waitUntil(response[1]());
          return respond(response[0]);
        } else {
          return respond(response);
        }
      } catch (e) {
        if (isDiscordError(e)) {
          const errorResponse = getErrorMessage(ctx, e.rawError);
          if (errorResponse) {
            return respond(errorResponse);
          }
        } else {
          console.error(e);
        }
        return respond({
          error: "You've found a super unlucky error. Try again later!",
          status: 500,
        });
      }
    } else if (customId.startsWith("p_")) {
      const ctx = new InteractionContext(rest, interaction, env);
      const guildId = interaction.guild_id;
      if (!guildId) {
        return respond({ error: "Must be in a guild context", status: 400 });
      }

      const componentId = getComponentId(
        type === ComponentType.Button
          ? { type, style: ButtonStyle.Primary, custom_id: customId }
          : { type, custom_id: customId },
      );
      if (componentId === undefined) {
        return respond({
          error: "Bad Request: Custom ID could not be resolved",
          status: 400,
        });
      }

      // need to do this before hotComponent logic so that we can resolve responsibleUser
      let guild: TriggerKVGuild;
      try {
        guild = await getchTriggerGuild(rest, env, guildId);
      } catch (e) {
        if (isDiscordError(e) && e.code === RESTJSONErrorCodes.UnknownGuild) {
          return respond(
            ctx.reply({
              content:
                "Discohook Utils needs to be a member of this server in order to use components.",
              ephemeral: true,
              components: [
                {
                  type: ComponentType.ActionRow,
                  components: [
                    {
                      type: ComponentType.Button,
                      style: ButtonStyle.Link,
                      label: "Add Bot",
                      url: `https://discord.com/oauth2/authorize?${new URLSearchParams(
                        {
                          client_id: interaction.application_id,
                          scope: "bot",
                          guild_id: guildId,
                          disable_guild_select: "true",
                          integration_type: String(
                            ApplicationIntegrationType.GuildInstall,
                          ),
                        },
                      )}`,
                    },
                  ],
                },
              ],
            }),
          );
        }
        throw e;
      }

      const db = getDb(env.HYPERDRIVE);
      // Jan 7 2026: Moving away from durable objects for component storage
      // for a few reasons:
      // - Cost
      // - May be introducing data-update latency
      // - Future bot version (non-worker) will not be able to easily access
      //   DOs and I expect it wouldn't benefit much from using them
      const kvKey = `custom-component-${componentId}`;
      let hotComponent = await env.KV.get<HotComponent>(kvKey, "json");
      if (!hotComponent) {
        const coldComponentPre =
          await db.query.discordMessageComponents.findFirst({
            where: (table, { eq }) => eq(table.id, componentId),
            columns: { id: true, guildId: true, channelId: true, data: true },
            with: {
              createdBy: { columns: { discordId: true } },
              updatedBy: { columns: { discordId: true } },
              componentsToFlows: {
                columns: {},
                with: {
                  flow: { with: { actions: { columns: { data: true } } } },
                },
              },
            },
          });

        if (!coldComponentPre) {
          return respond(
            ctx.reply({
              content:
                "No data could be found for this component. It may have been deleted by a moderator but not removed from the message.",
              ephemeral: true,
            }),
          );
        }
        const coldComponent = await ensureComponentFlows(coldComponentPre, db);

        const newHotComponent: HotComponent = {
          data: coldComponent.data,
          channelId: coldComponent.channelId?.toString(),
          guildId: coldComponent.guildId?.toString(),
          createdById: coldComponent.createdBy?.discordId?.toString(),
          updatedById: coldComponent.updatedBy?.discordId?.toString(),
        };
        if (!coldComponent.guildId) {
          // Allow the component creator to set this data since they can always
          // access the component's contents, unless they have insufficient
          // permissions within the server
          if (
            coldComponent.createdBy &&
            String(coldComponent.createdBy.discordId) === ctx.user.id
          ) {
            // I think this doesn't actually need to be checked, since the
            // hierarchy is checked later anyway?
            // if (guild.owner_id !== String(coldComponent.createdBy.discordId)) {
            //   newHotComponent.responsibleUser = await getResponsibleUser(
            //     rest,
            //     guild,
            //     String(coldComponent.createdBy.discordId),
            //     "created the component",
            //   );
            //   if (!newHotComponent.responsibleUser) {
            //     return respond(
            //       ctx.reply({
            //         content: [
            //           "This component hasn't been linked with a server, and the",
            //           "component owner could not be found in the current server.",
            //           "For security, the component cannot be moved automatically.",
            //         ].join(" "),
            //         ephemeral: true,
            //       }),
            //     );
            //   }
            //   const respPermissions = new PermissionsBitField(
            //     BigInt(newHotComponent.responsibleUser.guild_permissions),
            //   );
            //   if (!respPermissions.has(PermissionFlags.ManageWebhooks)) {
            //     return respond(
            //       ctx.reply({
            //         content: [
            //           "This component hasn't been linked with a server, and the",
            //           'component owner does not have the "Manage Webhooks',
            //           "permission in the current server.",
            //           "For security, the component cannot be moved automatically.",
            //         ].join(" "),
            //         ephemeral: true,
            //       }),
            //     );
            //   }
            // }

            // deprecated - we want to move to "placements" instead, wherein
            // a component can be "shared" between multiple channels or even
            // guilds at once
            await db
              .update(discordMessageComponents)
              .set({
                guildId: BigInt(guildId),
                channelId: BigInt(interaction.channel.id),
              })
              .where(eq(discordMessageComponents.id, componentId));

            newHotComponent.guildId = guildId;
            newHotComponent.channelId = interaction.channel.id;
          } else {
            return respond(
              ctx.reply({
                content: [
                  "This component hasn't been linked with a server. Please tell",
                  "the component owner (the person who created the component on",
                  "the Discohook site) to use the component at least once. This",
                  "will link the component with the current server. After you do",
                  "this, the component should work as expected.",
                ].join(" "),
                ephemeral: true,
              }),
            );
          }
        } else if (coldComponent.guildId.toString() !== interaction.guild_id) {
          // return respond({
          //   error: response.statusText,
          //   status: response.status,
          // });
          return ctx.reply({
            content: [
              "The server associated with this component does not match the",
              "current server. If this component should be able to be used in",
              "this server, contact support to have its server association",
              "changed. It is recommended that the component owner do this so",
              "we can verify that you are properly authorized.",
            ].join(" "),
            ephemeral: true,
          });
        }
        // I need to determine this at this level so that it can be cached,
        // but unfortunately it adds delay to the defer. Hopefully it's not
        // ultimately too much.
        if (!newHotComponent.responsibleUser) {
          const responsibleId =
            coldComponent.updatedBy?.discordId ||
            coldComponent.createdBy?.discordId;
          const responsibleUser = responsibleId
            ? await getResponsibleUser(
                rest,
                guild,
                String(responsibleId),
                coldComponent.updatedBy?.discordId
                  ? "most recently edited the component"
                  : "created the component",
              )
            : undefined;
          newHotComponent.responsibleUser = responsibleUser;
        }

        hotComponent = newHotComponent;
        eCtx.waitUntil(
          launchComponentKV(env, { componentId, ...newHotComponent }),
        );
      } else if (!hotComponent.responsibleUser) {
        // Attempt to resolve the user and re-store the component if it
        // was stored with IDs but no resolution
        const responsibleId =
          hotComponent.updatedById || hotComponent.createdById;
        if (responsibleId) {
          const responsibleUser = await getResponsibleUser(
            ctx.rest,
            guild,
            responsibleId,
            hotComponent.updatedById
              ? "most recently edited the component"
              : "created the component",
          );
          hotComponent.responsibleUser = responsibleUser;
          eCtx.waitUntil(
            launchComponentKV(env, { componentId, ...hotComponent }),
          );
        }
      }
      // Allow the guild owner OR an administrator with the highest guild role
      // to automatically take responsibility of unowned components.
      // This usually happens when they create a component on the site but have not logged in.
      // It's safe to "transfer" ownership since nobody already owns it, and it's safe to allow
      // this person to be responsible due to their already elevated permissions.

      const topRole = guild._roles
        ? sortRoles([...guild._roles])[0]
        : undefined;
      const userGuildPermissions = new PermissionsBitField(
        ...(ctx.interaction.member?.roles ?? []).map((id) =>
          BigInt(guild._roles?.find((r) => r.id === id)?.permissions ?? "0"),
        ),
      );
      if (
        !hotComponent.createdById &&
        (guild.owner_id === ctx.user.id ||
          (topRole &&
            ctx.interaction.member?.roles.includes(topRole.id) &&
            userGuildPermissions.has(PermissionFlags.Administrator)))
      ) {
        hotComponent.responsibleUser = {
          guild_permissions: userGuildPermissions.value.toString(),
          // channel_permissions: ctx.userPermissons.value.toString(),
          id: ctx.user.id,
          username: ctx.user.username,
          roles: ctx.interaction.member?.roles ?? [],
          reason:
            ctx.user.id === guild.owner_id
              ? "claimed unowned component as server owner"
              : "claimed unowned component as server admin + highest role",
        };
        eCtx.waitUntil(
          (async () => {
            await launchComponentKV(env, { componentId, ...hotComponent });
            await db.transaction(
              autoRollbackTx(async (tx) => {
                let dbUser = await tx.query.users.findFirst({
                  where: (users, { eq }) =>
                    eq(users.discordId, BigInt(ctx.user.id)),
                  columns: { id: true },
                });
                if (!dbUser) dbUser = await upsertDiscordUser(tx, ctx.user);

                await tx
                  .update(discordMessageComponents)
                  .set({ createdById: dbUser.id, updatedById: dbUser.id })
                  .where(eq(discordMessageComponents.id, componentId));
              }),
            );
          })(),
        );
      }
      const component = hotComponent;
      if (env.ENVIRONMENT === "dev") console.log({ component });

      const liveVars: LiveVariables = {
        guild,
        member: interaction.member,
        user: interaction.member?.user,
      };
      switch (interaction.data.component_type) {
        case ComponentType.ChannelSelect:
        case ComponentType.MentionableSelect:
        case ComponentType.UserSelect:
        case ComponentType.RoleSelect:
          liveVars.selected_values = interaction.data.values;
          liveVars.selected_resolved = interaction.data.resolved;
          break;
        case ComponentType.StringSelect:
          liveVars.selected_values = interaction.data.values;
          break;
        default:
          break;
      }

      let flows: DraftFlow[] = [];
      switch (component.data.type) {
        case ComponentType.Button: {
          if (component.data.type !== interaction.data.component_type) break;
          if (
            component.data.style === ButtonStyle.Link ||
            component.data.style === ButtonStyle.Premium
          ) {
            break;
          }
          flows = [component.data.flow];
          break;
        }
        case ComponentType.StringSelect: {
          if (component.data.type !== interaction.data.component_type) break;

          // While we do have the logic to handle multiple selected values,
          // it's currently unsupported behavior and is overwritten when
          // saving components. Nonetheless, if a user manually saved a select
          // menu allowing multiple values, we are able to deal with it
          // gracefully. Should we truncate here too?
          flows = Object.entries(component.data.flows)
            .filter(([key]) =>
              (
                interaction.data as APIMessageStringSelectInteractionData
              ).values.includes(key),
            )
            .map(([_, flow]) => flow);
          break;
        }
        case ComponentType.ChannelSelect:
        case ComponentType.MentionableSelect:
        case ComponentType.RoleSelect:
        case ComponentType.UserSelect: {
          if (component.data.type !== interaction.data.component_type) break;
          flows = [component.data.flow];
          break;
        }
        case OverflowMenuComponentType: {
          // The menu itself is never interacted with, only its items, except
          // for the select menu used to test item flows with /debug
          let key: string | undefined;
          if (
            (interaction.data.component_type as number) ===
            MenuActionItemComponentType
          ) {
            key = getMenuItemKey(customId);
          } else if (
            DEBUG &&
            interaction.data.component_type === ComponentType.StringSelect
          ) {
            key = interaction.data.values[0];
          }
          const flow = key ? component.data.flows?.[key] : undefined;
          if (flow) flows = [flow];
          break;
        }
        default:
          break;
      }

      if (env.ENVIRONMENT === "dev") console.log(flows.map((f) => f.actions));
      if (flows.length === 0) {
        const messageCreatedAt = Snowflake.parse(
          interaction.message.id,
          new Date(2015, 0),
        ).timestamp;
        const maybeMigrate =
          messageCreatedAt < new Date("2024-09-06").valueOf();

        return respond(
          liveVars.guild?.owner_id === ctx.user.id ||
            ctx.userPermissons.has(
              PermissionFlags.ManageMessages,
              PermissionFlags.ManageWebhooks,
            )
            ? ctx.reply({
                content: `${ctx.t("noComponentFlow")} ${
                  maybeMigrate ? ctx.t("noComponentFlowMigratePrompt") : ""
                }`,
                components: [
                  new ActionRowBuilder<ButtonBuilder>().addComponents(
                    new ButtonBuilder()
                      .setStyle(ButtonStyle.Link)
                      .setURL(
                        `${env.DISCOHOOK_ORIGIN}/edit/component/${componentId}`,
                      )
                      .setLabel(ctx.t("customize")),
                  ),
                ],
                ephemeral: true,
              })
            : ctx.updateMessage({}),
        );
      }

      // Don't like this. We should be returning a response
      // from one of the flows instead, especially for modals.
      eCtx.waitUntil(
        (async () => {
          const logger = new FlowLogger();
          const run = (flow: DraftFlow) => {
            return executeFlow({
              env,
              flow,
              rest,
              db,
              liveVars,
              setVars: {
                guildId,
                channelId: interaction.channel.id,
                messageId: interaction.message.id,
                userId: ctx.user.id,
              },
              ctx,
              recursion: 0,
              deferred: true,
              responsibleUser: component.responsibleUser,
              responsibleUserId: component.createdById,
              responsibilityReason: "created the component",
              log: logger,
              debug: DEBUG,
            });
          };

          if (DEBUG) {
            const processMsg = await ctx.followup.send({
              embeds: [{ title: "Processing...", color }],
              ephemeral: true,
            });

            const started = Date.now();
            const results = await Promise.race([
              (async (): Promise<FlowResult[]> => {
                try {
                  const flowResults = [];
                  for (const flow of flows) {
                    flowResults.push(await run(flow));
                  }
                  return flowResults;
                } catch (e) {
                  return [
                    {
                      status: "failure",
                      message: `Function failed to complete: ${e}`,
                    },
                  ];
                }
              })(),
              // Of course this will never actually happen because the
              // waitUntil limit is 30 seconds. So perhaps it should be
              // reduced but I don't like hardcoding the waitUntil timeout
              // (+ I don't know precisely how much time I have left)
              promiseTimeout<FlowResult[]>(840_000, [
                {
                  status: "failure",
                  message: "Timeout after 14m",
                },
              ]),
            ]);
            const ended = Date.now();

            await ctx.followup.editMessage(processMsg.id, {
              embeds: [getFlowDiagnosticEmbed(results, started, ended, logger)],
            });
          } else {
            for (const flow of flows) {
              const result = await run(flow);
              if (env.ENVIRONMENT === "dev") console.log(result);
            }
          }
        })(),
      );
      return respond(ctx.updateMessage({}));
    } else if (customId.startsWith("a_")) {
      // "Auto" components require only the state defined in their custom ID,
      // allowing them to have an unlimited timeout.
      // Example: `a_delete-reaction-role_123456789012345679:✨`
      //           auto  routing id       message id         reaction
      const { routingId } = parseAutoComponentId(customId);
      const handler = componentStore[
        routingId as ComponentRoutingId
      ] as ComponentCallbackT<APIMessageComponentInteraction>;
      if (!handler) {
        return respond({ error: "Unknown routing ID" });
      }

      const ctx = new InteractionContext(rest, interaction, env);
      try {
        const response = await handler(ctx);
        if (Array.isArray(response)) {
          eCtx.waitUntil(response[1]());
          return respond(response[0]);
        } else {
          return respond(response);
        }
      } catch (e) {
        if (isDiscordError(e)) {
          const errorResponse = getErrorMessage(ctx, e.rawError);
          if (errorResponse) {
            return respond(errorResponse);
          }
        } else {
          console.error(e);
        }
        return respond({
          error: "You've found a super unlucky error. Try again later!",
          status: 500,
        });
      }
    } else if (interaction.data.component_type === ComponentType.Button) {
      // Check for unmigrated buttons and migrate them
      const db = getDb(env.HYPERDRIVE);
      const ctx = new InteractionContext(rest, interaction, env);
      const guildId = interaction.guild_id;
      if (!guildId) {
        return respond({ error: "No guild ID" });
      }

      eCtx.waitUntil(
        (async () => {
          let inserted: (Pick<
            typeof discordMessageComponents.$inferSelect,
            "id" | "data"
          > & { createdBy: { discordId: bigint | null } | null })[];
          let rows: APIActionRowComponent<APIComponentInMessageActionRow>[];
          let guild: TriggerKVGuild;
          let oldIdMap: Record<string, string>;
          try {
            ({ inserted, rows, guild, oldIdMap } = await migrateLegacyButtons(
              ctx,
              db,
              guildId,
              interaction.message,
            ));
          } catch (e) {
            return respond(
              ctx.reply({
                content: String(e),
                flags: MessageFlags.Ephemeral,
              }),
            );
          }
          await ctx.followup.editOriginalMessage({ components: rows });

          const thisButton = inserted.find(
            (b) => String(b.id) === oldIdMap[customId],
          );
          if (
            thisButton &&
            thisButton.data.type === ComponentType.Button &&
            thisButton.data.style !== ButtonStyle.Link &&
            thisButton.data.style !== ButtonStyle.Premium
          ) {
            const liveVars: LiveVariables = {
              guild,
              member: interaction.member,
              user: interaction.member?.user,
            };
            const result = await executeFlow({
              env,
              flow: thisButton.data.flow,
              rest,
              db,
              liveVars,
              setVars: {
                channelId: interaction.channel.id,
                messageId: interaction.message.id,
                userId: ctx.user.id,
              },
              ctx,
              recursion: 0,
              deferred: true,
              responsibleUserId: thisButton.createdBy?.discordId?.toString(),
              responsibilityReason: "created the component",
            });
            if (env.ENVIRONMENT === "dev") console.log(result);
          }
        })(),
      );

      // We might have an ephemeral followup but our first followup is always
      // editOriginalMessage. Luckily this doesn't matter anymore.
      return respond(ctx.defer({ thinking: false, ephemeral: false }));
    }
    return respond({
      error: "Component custom ID does not contain a valid prefix",
    });
  } else if (interaction.type === InteractionType.ModalSubmit) {
    const { custom_id: customId } = interaction.data;
    if (customId.startsWith("t_")) {
      const state = await env.KV.get<MinimumKVComponentState>(
        `modal-${customId}`,
        "json",
      );
      if (!state) {
        return respond({ error: "Unknown modal" });
      }

      const handler = modalStore[state.componentRoutingId as ModalRoutingId];
      if (!handler) {
        return respond({ error: "Unknown routing ID" });
      }

      const ctx = new InteractionContext(rest, interaction, env, state);
      try {
        const response = await handler(ctx);
        if (state.componentOnce) {
          try {
            await env.KV.delete(`modal-${customId}`);
          } catch {}
        }
        if (Array.isArray(response)) {
          eCtx.waitUntil(response[1]());
          return respond(response[0]);
        } else {
          return respond(response);
        }
      } catch (e) {
        if (isDiscordError(e)) {
          const errorResponse = getErrorMessage(ctx, e.rawError);
          if (errorResponse) {
            return respond(errorResponse);
          }
        } else {
          console.error(e);
        }
        return respond({
          error: "You've found a super unlucky error. Try again later!",
          status: 500,
        });
      }
    } else if (customId.startsWith("a_")) {
      const { routingId } = parseAutoComponentId(customId);
      const handler = modalStore[routingId as ModalRoutingId];
      if (!handler) {
        return respond({ error: "Unknown routing ID" });
      }

      const ctx = new InteractionContext(rest, interaction, env);
      try {
        const response = await handler(ctx);
        if (Array.isArray(response)) {
          eCtx.waitUntil(response[1]());
          return respond(response[0]);
        } else {
          return respond(response);
        }
      } catch (e) {
        if (isDiscordError(e)) {
          const errorResponse = getErrorMessage(ctx, e.rawError);
          if (errorResponse) {
            return respond(errorResponse);
          }
        } else {
          console.error(e);
        }
        return respond({
          error: "You've found a super unlucky error. Try again later!",
          status: 500,
        });
      }
    }
  }

  console.error("Unknown interaction type");
  return respond({ error: "Unknown interaction type" });
};

router.post("/", handleInteraction);

interface KVCustomBot {
  applicationId: string;
  publicKey: string;
  token: string | null;
}

router.post(
  "/custom/:botId",
  async (request, env: Env, eCtx: ExecutionContext) => {
    // is a durable object faster?
    const config = await env.KV.get<KVCustomBot>(
      `custom-bot-${request.params.botId}`,
      "json",
    );
    if (!config) {
      return new Response("Unknown bot ID", { status: 404 });
    }
    return await handleInteraction(
      request,
      {
        ...env,
        // This might cause some confusion if the custom
        // bot's token does not match the ID
        DISCORD_APPLICATION_ID: config.applicationId,
        DISCORD_TOKEN: config.token ?? env.DISCORD_TOKEN,
        DISCORD_PUBLIC_KEY: config.publicKey,
      },
      eCtx,
    );
  },
);

router.post("/ws", async (request, env: Env, eCtx: ExecutionContext) => {
  const auth = request.headers.get("Authorization");
  if (!auth || !env.DISCORD_TOKEN) {
    return new Response(null, { status: 401 });
  }
  const [scope, token] = auth.split(" ");
  if (scope !== "Bot" || token !== env.DISCORD_TOKEN) {
    return new Response(null, { status: 403 });
  }

  const eventName = request.headers.get("X-Discohook-Event");
  if (!eventName) {
    return new Response(null, { status: 400 });
  }

  const query = new URL(request.url).searchParams;
  const wait = query.get("wait") === "true";

  console.log(`[/ws] Handling ${eventName}`);
  const callback =
    gatewayEventNameToCallback[eventName as GatewayDispatchEvents];
  if (callback && wait) {
    try {
      await callback(env, await request.json());
    } catch (e) {
      console.error(e);
      return respond({ error: String(e), status: 500 });
    }
    return new Response(null, { status: 204 });
  } else if (callback) {
    eCtx.waitUntil(callback(env, await request.json(), true));
    return new Response(null, { status: 204 });
  }
  return respond({ error: "No event callback found.", status: 404 });
});

router.post("/ws/bulk", async (request, env: Env, eCtx: ExecutionContext) => {
  const auth = request.headers.get("Authorization");
  if (!auth || !env.DISCORD_TOKEN) {
    return new Response(null, { status: 401 });
  }
  const [scope, token] = auth.split(" ");
  if (scope !== "Bot" || token !== env.DISCORD_TOKEN) {
    return new Response(null, { status: 403 });
  }

  const data = (
    (await request.json()) as {
      t: GatewayDispatchEvents;
      d: any;
      ms: number;
    }[]
  ).sort((p) => p.ms);

  const callbacks: (() => Promise<void>)[] = [];
  for (const payload of data) {
    const callback = gatewayEventNameToCallback[payload.t];
    if (callback) {
      callbacks.push(async () =>
        callback(env, payload.d, true).catch(console.error),
      );
    }
  }

  if (callbacks.length === 0) {
    return respond({ error: "No event callback found.", status: 404 });
  }

  function getTargetId(payload: (typeof data)[number]): string[] | null {
    switch (payload.t) {
      case GatewayDispatchEvents.GuildMemberAdd:
        return [payload.d.guild_id, payload.d.user.id];
      case GatewayDispatchEvents.GuildMemberRemove:
        return [payload.d.guild_id, payload.d.user?.id];
      case GatewayDispatchEvents.MessageReactionAdd:
        return [payload.d.guild_id, payload.d.user_id];
      case GatewayDispatchEvents.MessageReactionRemove:
        return [payload.d.guild_id, payload.d.user_id];
      default:
        return null;
    }
  }

  console.log({
    message: `Handling ${callbacks.length} events`,
    events: data.map((payload) => ({
      t: payload.t,
      target_id: getTargetId(payload),
    })),
  });
  eCtx.waitUntil(Promise.all(callbacks.map((c) => c())));

  // force the connection to stay alive a bit longer. this should give us 32
  // seconds to finish handling all events + the time that has already elapsed.
  // It also should let errors encountered in the first 2s get logged with the
  // event.
  await sleep(2000);

  return new Response(null, { status: 204 });
});

router.post("/events", async (request, env: Env, eCtx: ExecutionContext) => {
  const { isValid, body } = await server.verifyDiscordRequest<APIWebhookEvent>(
    request,
    env,
  );
  if (!isValid || !body) {
    return new Response("Bad request signature.", { status: 401 });
  }

  switch (body.type) {
    case WebhookEventType.Ping: {
      return new Response(null, { status: 204 });
    }
    case WebhookEventType.Event: {
      break;
    }
    default:
      return new Response(null, { status: 204 });
  }

  console.log("[/events] Handling", body.event.type);
  const callback = webhookEventNameToCallback[body.event.type];
  if (callback) {
    eCtx.waitUntil(callback(env, body.event.data, true));
  } else {
    console.error("No event callback found for", body.event.type);
  }
  return new Response(null, { status: 204 });
});

router.post("/flow/resume", async (request, env: Env) => {
  const token = request.headers.get("Authorization");
  if (!token || !env.BOUNCER_JWT_KEY) {
    return new Response(null, { status: 401 });
  }

  const key = new TextEncoder().encode(env.BOUNCER_JWT_KEY);
  try {
    await jwtVerify(token, key, {
      issuer: "discohook:bouncer",
      audience: "discohook:bot",
    });
  } catch {
    return new Response(null, { status: 403 });
  }

  const raw = await request.json();
  const result = await resumeFlowFromBouncer(env, raw);
  return new Response(JSON.stringify(result), {
    status: result.status === "success" ? 200 : 500,
    headers: { "Content-Type": "application/json" },
  });
});

router.all("*", () => new Response("Not Found.", { status: 404 }));

async function verifyDiscordRequest<T>(request: Request, env: Env) {
  const signature = request.headers.get("x-signature-ed25519");
  const timestamp = request.headers.get("x-signature-timestamp");
  const valid =
    signature &&
    timestamp &&
    (await isValidRequest(
      request,
      env.DISCORD_PUBLIC_KEY,
      PlatformAlgorithm.Cloudflare,
    ));
  if (!valid) {
    return { isValid: false };
  }

  const body = (await request.json()) as T;
  return { body, isValid: true };
}

const server = {
  verifyDiscordRequest,
  fetch: async (request: Request, env: Env, ctx: ExecutionContext) => {
    if (env.ENVIRONMENT === "dev") {
      env.HYPERDRIVE = { connectionString: env.DATABASE_URL } as Hyperdrive;
    }
    if (env.APPLICATIONS_RAW) {
      env.APPLICATIONS = JSON.parse(env.APPLICATIONS_RAW);
    } else {
      env.APPLICATIONS = {};
    }
    // Duplicate the "main" bot token so that custom bots can still access the same webhooks
    env.APPLICATIONS[env.DISCORD_APPLICATION_ID] = env.DISCORD_TOKEN;

    const kv = getRedis(env);
    // Not strictly compatible due to `get()` missing some features that we don't use
    env.KV = kv;

    return router.handle(request, env, ctx);
  },
};

export default server;
