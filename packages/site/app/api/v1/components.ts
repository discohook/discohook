import {
  ButtonStyle,
  ComponentType,
  MenuActionItemStyle,
} from "discord-api-types/v10";
import { data as json } from "react-router";
import z from "zod/v3";
import { parseQuery } from "zodix";
import { getUserId } from "~/session.server";
import {
  autoRollbackTx,
  discordMessageComponents,
  ensureComponentFlows,
  getDb,
  inArray,
  type DraftComponent,
} from "~/store.server";
import {
  ZodAPIMenuActionItemComponent,
  ZodAPIMessageActionRowComponent,
} from "~/types/components";
import type { ActionArgs, LoaderArgs } from "~/util/loader";
import { asOverflowMenu, toStorableOverflowMenu } from "~/util/overflowMenu";
import { snowflakeAsString, zxParseJson } from "~/util/zod";

export const loader = async ({ request, context }: LoaderArgs) => {
  const { id: ids } = parseQuery(
    request,
    {
      id: snowflakeAsString()
        .array()
        .min(1)
        // 25 for normal messages, but potentially up to 35 in CV2 (40 total - 5 action rows)
        .max(35 * 10),
    },
    {
      parser: (params) => ({ id: params.getAll("id") }),
    },
  );
  const userId = await getUserId(request, context);

  const db = getDb(context.env.HYPERDRIVE);
  const components = await db.transaction(
    autoRollbackTx(async (tx) => {
      const components = await tx.query.discordMessageComponents.findMany({
        where: inArray(discordMessageComponents.id, ids),
        columns: {
          id: true,
          data: true,
          draft: true,
          createdById: true,
        },
        with: {
          componentsToFlows: {
            columns: {},
            with: { flow: { with: { actions: { columns: { data: true } } } } },
          },
          // Not sure yet how we can efficiently show this in the editor without
          // outdated state causing confusion down the line
          // updatedBy: { columns: { discordId: true } },
        },
      });
      for (const component of components) {
        await ensureComponentFlows(component, db);
      }
      return components;
    }),
  );

  return components
    .filter((c) => !c.createdById || c.createdById === userId)
    .map((c) => ({
      id: String(c.id),
      data: c.data,
      draft: c.draft,
    }));
};

export const action = async ({ request, context }: ActionArgs) => {
  const component = await zxParseJson(
    request,
    z.union([ZodAPIMessageActionRowComponent, ZodAPIMenuActionItemComponent]),
  );
  if (component.type === ComponentType.OverflowMenu) {
    throw json(
      { message: "Top-level overflow menus cannot be submitted; submit items instead" },
      { status: 400 },
    );
  }
  if (
    component.type === ComponentType.MenuActionItem &&
    (!("custom_id" in component) ||
      component.style === MenuActionItemStyle.Link)
  ) {
    throw json(
      { message: "Non-interactive menu action items cannot be submitted here" },
      { status: 400 },
    );
  }

  const userId = await getUserId(request, context);

  const db = getDb(context.env.HYPERDRIVE);

  const inserted = (
    await db
      .insert(discordMessageComponents)
      .values({
        type: component.type,
        data: ((): DraftComponent => {
          // @ts-expect-error
          const { custom_id: _, _key: __, ...c } = component;
          switch (c.type) {
            case ComponentType.Button: {
              if (
                c.style === ButtonStyle.Link ||
                c.style === ButtonStyle.Premium
              ) {
                return c;
              }
              return { ...c, flow: c.flow ?? { actions: [] } };
            }
            case ComponentType.MenuActionItem: {
              return { ...c, flow: c.flow ?? { actions: [] } };
            }
            case ComponentType.StringSelect: {
              return {
                ...c,
                // Force max 1 value until we support otherwise
                // I want to make it so selects with >1 max_values share one
                // flow for all options, like with autofill selects. And also
                // a way to tell which values have been selected - `{values[n]}`?
                minValues: 1,
                maxValues: 1,
                flows: c.flows ?? {},
              };
            }
            case ComponentType.UserSelect:
            case ComponentType.RoleSelect:
            case ComponentType.MentionableSelect:
            case ComponentType.ChannelSelect: {
              const {
                default_values: defaultValues,
                min_values: _,
                max_values: __,
                ...rest
              } = c;
              return {
                ...rest,
                // See above
                minValues: 1,
                maxValues: 1,
                flow: c.flow ?? { actions: [] },
                defaultValues,
              };
            }
            default: {
              // Overflow menus are hidden from our component types for now
              const menu = asOverflowMenu(c);
              if (menu) return toStorableOverflowMenu(menu);
              break;
            }
          }
          // Shouldn't happen
          throw Error("Unsupported component type");
        })(),
        draft: true,
        createdById: userId,
      })
      .returning({
        id: discordMessageComponents.id,
        data: discordMessageComponents.data,
        draft: discordMessageComponents.draft,
      })
  )[0];

  // We create durable objects for all new draft components so that they can
  // self-expire if they haven't been touched.
  const doId = context.env.DRAFT_CLEANER.idFromName(String(inserted.id));
  const stub = context.env.DRAFT_CLEANER.get(doId);
  await stub.fetch(`http://do/?id=${inserted.id}`);

  return inserted;
};
