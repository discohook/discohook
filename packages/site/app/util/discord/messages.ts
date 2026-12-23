import { isLinkButton } from "discord-api-types/utils/v10";
import {
  type APIActionRowComponent,
  type APIButtonComponent,
  type APIButtonComponentWithCustomId,
  type APIButtonComponentWithSKUId,
  type APICollapsibleComponent,
  type APIComponentInContainer,
  type APIContainerComponent,
  type APIEmbedImage,
  type APIEmbedVideo,
  type APIFileComponent,
  type APIGuild,
  type APIMediaGalleryComponent,
  type APIMediaGalleryItem,
  type APIMenuActionItemComponent,
  type APIMenuActionItemComponentWithCustomId,
  type APIMessage,
  type APIMessageComponent,
  type APISectionComponent,
  type APISelectMenuComponent,
  type APITextDisplayComponent,
  type APIUnfurledMediaItem,
  ButtonStyle,
  ComponentType,
  EmbedMediaFlags,
  GuildPremiumTier,
  MenuActionItemStyle,
  MessageFlags,
  UnfurledMediaItemFlags,
} from "discord-api-types/v10";
import { MessageFlagsBitField } from "discord-bitflag";
import type {
  APIButtonComponentWithURL,
  APIComponentInMessageActionRow,
  APIMessageTopLevelComponent,
  APIOverflowMenuComponent,
  APIOverflowMenuGroup,
} from "~/types/QueryData";
import type { QueryDataMessageDataRaw } from "~/types/QueryData-raw";
import {
  asOverflowMenu,
  getMenuItems,
  OverflowMenuComponentType,
} from "../overflowMenu";
import {
  MAX_FILE_SIZE_DEFAULT,
  MAX_FILE_SIZE_TIER_2,
  MAX_FILE_SIZE_TIER_3,
  MAX_TOTAL_COMPONENTS,
  MAX_V1_ROWS,
} from "../constants";

export const isSkuButton = (
  component: Pick<APIButtonComponent, "type" | "style">,
): component is APIButtonComponentWithSKUId =>
  component.type === ComponentType.Button &&
  component.style === ButtonStyle.Premium;

export const hasCustomId = (
  component: APIMessageComponent | APIMenuActionItemComponent,
): component is APIButtonComponentWithCustomId | APISelectMenuComponent =>
  ((component.type === ComponentType.Button &&
    !isSkuButton(component) &&
    !isLinkButton(component)) ||
    component.type === ComponentType.StringSelect ||
    component.type === ComponentType.RoleSelect ||
    component.type === ComponentType.UserSelect ||
    component.type === ComponentType.ChannelSelect ||
    component.type === ComponentType.MentionableSelect ||
    (component.type === ComponentType.MenuActionItem &&
      component.style !== MenuActionItemStyle.Link)) &&
  !!component.custom_id;

export const isActionRow = (
  component: APIMessageTopLevelComponent,
): component is APIActionRowComponent<APIComponentInMessageActionRow> =>
  component.type === ComponentType.ActionRow;

export const onlyActionRows = (
  components: APIMessageTopLevelComponent[],
  /**
   * Also look for action rows within containers,
   * useful if you do not need sibling context.
   */
  includeNested?: boolean,
) => {
  const rows: APIActionRowComponent<APIComponentInMessageActionRow>[] = [];
  if (includeNested) {
    for (const component of components) {
      if (component.type === ComponentType.Container) {
        rows.push(...component.components.filter(isActionRow));
      } else if (component.type === ComponentType.ActionRow) {
        rows.push(component);
      }
    }
  } else {
    rows.push(...components.filter(isActionRow));
  }
  return rows;
};

export const extractInteractiveComponents = (
  components: APIMessageTopLevelComponent[],
): APIComponentInMessageActionRow[] => {
  return extractComponentsByType(components, [
    ComponentType.Button,
    ComponentType.ChannelSelect,
    ComponentType.MentionableSelect,
    ComponentType.RoleSelect,
    ComponentType.StringSelect,
    ComponentType.UserSelect,
    ComponentType.MenuActionItem,
  ]) as APIComponentInMessageActionRow[];
};

export const extractComponentsByType = <T extends ComponentType>(
  components: APIMessageTopLevelComponent[],
  types: T[],
): Extract<APIMessageComponent, { type: T }>[] => {
  const match = (c: { type: ComponentType }) => types.includes(c.type as T);
  const found: APIMessageComponent[] = [];

  for (const component of components) {
    if (match(component)) found.push(component);

    switch (component.type) {
      case ComponentType.Container:
        found.push(
          ...(extractComponentsByType(
            component.components,
            types,
          ) as typeof components),
        );
        break;
      case ComponentType.Collapsible:
        for (const item of component.items) {
          const ofChildren = extractComponentsByType(
            item.components,
            types,
          ) as typeof components;
          found.push(...ofChildren);
        }
        break;
      case ComponentType.ActionRow:
        found.push(...component.components.filter(match));
        break;
      case ComponentType.Section:
        if (match(component.accessory)) {
          found.push(component.accessory);
        }
        break;
      default:
        break;
    }
  }
  return found as Extract<APIMessageComponent, { type: T }>[];
};

export const isComponentsV2 = (message: Pick<APIMessage, "flags">): boolean =>
  new MessageFlagsBitField(message.flags ?? 0).has(MessageFlags.IsComponentsV2);

export const isStorableComponent = (
  component:
    | APIComponentInMessageActionRow
    | APIMessageTopLevelComponent
    | APIComponentInContainer
    | APIMenuActionItemComponent,
): component is
  | APIButtonComponentWithCustomId
  | APIButtonComponentWithURL
  | APISelectMenuComponent
  | APIMenuActionItemComponentWithCustomId => {
  return (
    [
      ComponentType.StringSelect,
      ComponentType.ChannelSelect,
      ComponentType.MentionableSelect,
      ComponentType.RoleSelect,
      ComponentType.UserSelect,
    ].includes(component.type) ||
    // Overflow menus are hidden from our component types for now
    !!asOverflowMenu(component) ||
    (component.type === ComponentType.Button &&
      component.style !== ButtonStyle.Premium) ||
    (component.type === ComponentType.MenuActionItem &&
      component.style !== MenuActionItemStyle.Link)
  );
};

/**
 * Overflow menu items count toward the total component limit, but they are
 * nested deeper than we otherwise count, so they get counted separately.
 */
const countOverflowMenuItems = (component: { type: number }): number => {
  const menu = asOverflowMenu(component);
  if (menu) return getMenuItems(menu).length;
  let count = 0;
  if ("accessory" in component && component.accessory) {
    count += countOverflowMenuItems(component.accessory as { type: number });
  }
  if ("components" in component && Array.isArray(component.components)) {
    for (const child of component.components) {
      count += countOverflowMenuItems(child);
    }
  }
  return count;
}

/** copy an OverflowMenu component without its `custom_id`s or `_key`s */
export const cloneOverflowMenuComponent = (
  component: APIOverflowMenuComponent,
): APIOverflowMenuComponent => {
  const newMenu: APIOverflowMenuComponent = {
    type: component.type,
    groups: [],
  };
  for (const group of component.groups) {
    const newGroup: APIOverflowMenuGroup = {
      label: group.label,
      components: [],
    };
    for (const actionItem of group.components) {
      const { _key: _, ...item } = actionItem;
      if (isStorableComponent(item)) {
        // will re-compute as needed
        item.custom_id = "";
      }
      newGroup.components.push(item);
    }
    newMenu.groups.push(newGroup);
  }
  return newMenu;
};

export const getTotalComponentsCount = (
  components: APIMessageTopLevelComponent[],
): number =>
  components
    ?.map(
      (c) =>
        1 +
        ("components" in c ? c.components.length : 0) +
        countOverflowMenuItems(c),
    )
    .reduce((a, b) => a + b, 0) ?? 0;

export const getRemainingComponentsCount = (
  components: APIMessageTopLevelComponent[],
  v2?: boolean,
): number => {
  const isV2 =
    v2 ??
    // Auto detect if not provided
    components.find((c) => c.type !== ComponentType.ActionRow) !== undefined;
  return isV2
    ? MAX_TOTAL_COMPONENTS - getTotalComponentsCount(components)
    : MAX_V1_ROWS - components.length;
};

const embedMediaToUnfurledMediaItem = (
  original: APIEmbedImage | APIEmbedVideo,
): APIUnfurledMediaItem => {
  const originalFlags = original.flags ?? 0;
  let flags = 0 as UnfurledMediaItemFlags;
  // easier to do bitmath here since we dont have BitFields for either of these
  if (
    (originalFlags & EmbedMediaFlags.IsAnimated) ===
    EmbedMediaFlags.IsAnimated
  ) {
    flags |= UnfurledMediaItemFlags.IsAnimated;
  }
  return {
    url: original.url ?? "http://localhost#embedMediaToUnfurledMediaItem",
    proxy_url: original.proxy_url,
    content_type: original.content_type,
    flags,
    width: original.width,
    height: original.height,
  };
};

// not in love with this function name
// TODO: add collapsible? what are we using this for
/**
 * Returns true if the component may house storable components, either
 * immediately (action row), under another layer of components (container),
 * or as the section accessory.
 */
export const isComponentHousable = (
  component: APIMessageComponent,
): component is
  | APIContainerComponent
  | APIActionRowComponent<APIComponentInMessageActionRow>
  | APISectionComponent =>
  [
    ComponentType.Container,
    ComponentType.ActionRow,
    ComponentType.Section,
  ].includes(component.type);

export const convertMessageToComponents = (
  message: QueryDataMessageDataRaw,
) => {
  const flags = new MessageFlagsBitField(message.flags ?? 0);
  if (flags.has(MessageFlags.IsComponentsV2)) return message;
  flags.add(MessageFlags.IsComponentsV2);

  const { content, embeds, components, flags: _, ...keepData } = message;
  const data: QueryDataMessageDataRaw = {
    flags: Number(flags.value),
    ...keepData,
  };

  data.components = [];
  if (content) {
    data.components.push({ type: ComponentType.TextDisplay, content });
  }
  for (const embed of embeds ?? []) {
    const container: APIContainerComponent = {
      type: ComponentType.Container,
      accent_color: embed.color,
      components: [],
    };

    if (embed.author) {
      container.components.push({
        type: ComponentType.TextDisplay,
        content: embed.author.url
          ? `-# [${embed.author.name}](${embed.author.url})`
          : `-# ${embed.author.name}`,
      });
    }

    const addBody = <T extends typeof container.components>(
      components: T,
    ): T => {
      if (embed.title) {
        components.push({
          type: ComponentType.TextDisplay,
          content: embed.url
            ? `### [${embed.title}](${embed.url})`
            : `### ${embed.title}`,
        });
      }
      if (embed.description) {
        // This alone may push the message over the text limit (4096 vs 4000)
        // In an effort to minimize loss, I'm choosing not to strip the text.
        // It won't fail zod validation, but it will fail when the user sends
        // it to Discord
        components.push({
          type: ComponentType.TextDisplay,
          content: embed.description,
        });
      }
      if (embed.fields?.length) {
        components.push({
          type: ComponentType.TextDisplay,
          content: embed.fields
            .map((field) => `**${field.name}**\n\n${field.value}`)
            .join("\n"),
        });
      }
      return components;
    };

    if (embed.thumbnail) {
      container.components.push({
        type: ComponentType.Section,
        components: addBody([]),
        accessory: {
          type: ComponentType.Thumbnail,
          media: embedMediaToUnfurledMediaItem(embed.thumbnail),
        },
      });
    } else {
      addBody(container.components);
    }

    if (embed.image) {
      const item: APIMediaGalleryItem = {
        media: embedMediaToUnfurledMediaItem(embed.image),
      };
      const extantGallery = container.components.find(
        (c) => c.type === ComponentType.MediaGallery,
      );
      if (extantGallery) {
        extantGallery.items.push(item);
      } else {
        container.components.push({
          type: ComponentType.MediaGallery,
          items: [item],
        });
      }
    }
    if (embed.video?.url) {
      container.components.push({
        type: ComponentType.MediaGallery,
        items: [{ media: embedMediaToUnfurledMediaItem(embed.video) }],
      });
    }

    if (embed.footer) {
      container.components.push({
        type: ComponentType.TextDisplay,
        content: `-# ${embed.footer.text}`,
      });
    }

    data.components.push(container);
  }

  // Only going to be action rows
  if (components) {
    data.components.push(...components);
  }

  return data;
};

/**
 *
 * @param type Type of component
 * @param seed Whether to seed an empty child that the user is likely to add
 *  anyway, e.g. a media gallery or collapsible item
 * @returns
 */
export const getBlankComponent = (type: ComponentType, seed = false) => {
  switch (type) {
    case ComponentType.TextDisplay: {
      return { type, content: "" } satisfies APITextDisplayComponent;
    }
    case ComponentType.File: {
      return { type, file: { url: "" } } satisfies APIFileComponent;
    }
    case ComponentType.MediaGallery: {
      return {
        type,
        items: seed ? [{ media: { url: "" } }] : [],
      } satisfies APIMediaGalleryComponent;
    }
    case ComponentType.Separator: {
      return { type };
    }
    case ComponentType.ActionRow: {
      return { type, components: [] };
    }
    case ComponentType.Collapsible: {
      return {
        type,
        items: seed ? [{ label: "", components: [] }] : [],
      } satisfies APICollapsibleComponent;
    }
    case ComponentType.Container: {
      return { type, components: [] } satisfies APIContainerComponent;
    }
    default:
      return null;
  }
};

const hexTimestampToDate = (hex: string): Date =>
  new Date(Number.parseInt(hex.replace(/^0x/i, ""), 16) * 1000);

export const parseAttachmentParams = (params: URLSearchParams) => {
  const ex = params.get("ex");
  const is = params.get("is");
  const hm = params.get("hm");
  return {
    ex: ex ? hexTimestampToDate(ex) : null,
    is: is ? hexTimestampToDate(is) : null,
    hm,
    sv: params.get("sv") === "1",
  };
};

export const parseAttachmentUrl = (url: string) => {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw Error(`Invalid attachment URL: ${url}`);
  }
  const [_, __, channelId, attachmentId, filename] = parsed.pathname.split("/");
  return {
    channelId,
    attachmentId,
    filename,
    ...parseAttachmentParams(parsed.searchParams),
  };
};

export const isDiscordAttachmentUrl = (url: string | URL): boolean => {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return (
    ["media.discordapp.net", "cdn.discordapp.com"].includes(u.hostname) &&
    u.pathname.startsWith("/attachments")
  );
};

export const calculateMaxFileSize = (
  guild: Pick<APIGuild, "premium_tier" | "features">,
): number => {
  switch (guild.premium_tier) {
    case GuildPremiumTier.Tier3:
      return MAX_FILE_SIZE_TIER_3;
    case GuildPremiumTier.Tier2:
      return MAX_FILE_SIZE_TIER_2;
    default:
      return MAX_FILE_SIZE_DEFAULT;
  }
};
