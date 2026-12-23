import type { APIMessageComponentEmoji } from "discord-api-types/v10";
import type { DraftFlow } from "~/store.server";

/**
 * Overflow menus are still in preview, so the version of discord-api-types
 * that we use doesn't know about them yet. Once it does, these can be swapped
 * for `ComponentType.OverflowMenu` and `ComponentType.MenuActionItem`.
 *
 * These are duplicated from `store` because that package can't be imported
 * by client code.
 */
export const OverflowMenuComponentType = 25 as const;
export type OverflowMenuComponentType = typeof OverflowMenuComponentType;

export const MenuActionItemComponentType = 26 as const;
export type MenuActionItemComponentType = typeof MenuActionItemComponentType;

// Plain object rather than an enum so that the copies of this in `store` and
// `site` are interchangeable
export const MenuActionItemStyle = {
  /** A standard action */
  Default: 1,
  /** An action with irreversible consequences */
  Danger: 2,
  /** Navigates to a URL */
  Link: 3,
} as const;
export type MenuActionItemStyle =
  (typeof MenuActionItemStyle)[keyof typeof MenuActionItemStyle];

/** 1-8 groups per menu */
export const MAX_OVERFLOW_MENU_GROUPS = 8;
/** 8 items total across all groups */
export const MAX_OVERFLOW_MENU_ITEMS = 8;
export const MAX_OVERFLOW_MENU_GROUP_LABEL_LENGTH = 80;
export const MAX_MENU_ACTION_ITEM_LABEL_LENGTH = 80;
export const MAX_MENU_ACTION_ITEM_DESCRIPTION_LENGTH = 100;
export const MAX_MENU_ACTION_ITEM_URL_LENGTH = 512;

export interface APIMenuActionItemComponent {
  type: MenuActionItemComponentType;
  id?: number;
  /**
   * Required for non-link items. Before the menu has been saved, this is a
   * plain key. After, it is `p_{component id}:{key}`, which is also what's
   * sent to Discord.
   */
  custom_id?: string;
  label: string;
  style?: MenuActionItemStyle;
  description?: string;
  url?: string;
  emoji?: APIMessageComponentEmoji;
  disabled?: boolean;
  /** editor-only identifier */
  _key?: string;
}

export interface APIOverflowMenuGroup {
  label?: string;
  components: APIMenuActionItemComponent[];
  /** editor-only identifier */
  _key?: string;
}

export interface APIOverflowMenuComponent {
  type: OverflowMenuComponentType;
  id?: number;
  groups: APIOverflowMenuGroup[];
  /**
   * Editor-only `p_{id}` reference to the stored component. Overflow menus
   * don't have a custom ID of their own on Discord, so this is removed before
   * sending; see `getOverflowMenuId` for how it's recovered afterwards.
   */
  custom_id?: string;
  /** Keyed by item key (the `custom_id` without its `p_{id}:` prefix) */
  flows?: Record<string, DraftFlow>;
  /** editor-only identifier */
  _key?: string;
}

const ITEM_PREFIX_RE = /^p_(\d+):(.+)$/;

export const isOverflowMenu = (component: {
  type: number;
}): component is APIOverflowMenuComponent =>
  component.type === OverflowMenuComponentType;

/**
 * Most of our component types (and discord-api-types') don't include overflow
 * menus yet, so a type guard would narrow to `never` in a lot of places. This
 * returns the component typed as a menu instead, or `undefined`.
 */
export const asOverflowMenu = (
  component: { type: number } | null | undefined,
): APIOverflowMenuComponent | undefined =>
  component?.type === OverflowMenuComponentType
    ? (component as unknown as APIOverflowMenuComponent)
    : undefined;

export const isLinkMenuItem = (
  item: Pick<APIMenuActionItemComponent, "style">,
): boolean => item.style === MenuActionItemStyle.Link;

export const getMenuItems = (
  menu: Pick<APIOverflowMenuComponent, "groups">,
): APIMenuActionItemComponent[] =>
  menu.groups.flatMap((group) => group.components);

/**
 * The key for an item, which is what its flow is stored under.
 * Accepts either a bare key or a full `p_{id}:{key}` custom ID.
 */
export const getMenuItemKey = (customId: string): string => {
  const match = customId.match(ITEM_PREFIX_RE);
  return match ? match[2] : customId;
};

export const newMenuItemKey = () => {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let result = "";
  for (let i = 0; i < 10; i += 1) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
};

/**
 * Resolve the stored component ID for an overflow menu, whether it came from
 * the editor (has an editor-only `custom_id`) or from Discord (only its items
 * have custom IDs).
 */
export const getOverflowMenuId = (
  menu: Pick<APIOverflowMenuComponent, "groups" | "custom_id">,
): bigint | undefined => {
  if (menu.custom_id && /^p_\d+$/.test(menu.custom_id)) {
    return BigInt(menu.custom_id.replace(/^p_/, ""));
  }
  for (const item of getMenuItems(menu)) {
    const match = item.custom_id?.match(ITEM_PREFIX_RE);
    if (match) return BigInt(match[1]);
  }
  return undefined;
};

/** Set every non-link item's custom ID to `p_{id}:{key}` */
export const prefixMenuItemCustomIds = <
  T extends Pick<APIOverflowMenuComponent, "groups">,
>(
  menu: T,
  componentId: string | bigint,
): T => {
  for (const item of getMenuItems(menu)) {
    if (isLinkMenuItem(item)) {
      item.custom_id = undefined;
      continue;
    }
    const key = item.custom_id ? getMenuItemKey(item.custom_id) : undefined;
    item.custom_id = `p_${componentId}:${key || newMenuItemKey()}`;
  }
  return menu;
};

/**
 * Inverse of `prefixMenuItemCustomIds`, used when storing a menu. Also makes
 * sure every non-link item has a key and link items don't.
 */
export const unprefixMenuItemCustomIds = <
  T extends Pick<APIOverflowMenuComponent, "groups">,
>(
  menu: T,
): T => {
  for (const item of getMenuItems(menu)) {
    if (isLinkMenuItem(item)) {
      item.custom_id = undefined;
      continue;
    }
    item.custom_id = item.custom_id
      ? getMenuItemKey(item.custom_id)
      : newMenuItemKey();
  }
  return menu;
};

/**
 * Convert an editor menu to what Discord expects: no editor-only fields, and
 * non-link items have a fully qualified custom ID if the menu has been saved.
 */
export const toDiscordOverflowMenu = (
  menu: APIOverflowMenuComponent,
): APIOverflowMenuComponent => {
  const id = getOverflowMenuId(menu);
  return {
    type: menu.type,
    id: menu.id,
    groups: menu.groups.map((group) => ({
      label: group.label || undefined,
      components: group.components.map(({ _key, ...item }) => {
        if (isLinkMenuItem(item)) {
          return { ...item, custom_id: undefined };
        }
        if (id !== undefined && item.custom_id) {
          return {
            ...item,
            custom_id: `p_${id}:${getMenuItemKey(item.custom_id)}`,
          };
        }
        return item;
      }),
    })),
  };
};

/** Shape stored in the database; see `StorableOverflowMenuResolved` */
export interface StorableOverflowMenu {
  type: OverflowMenuComponentType;
  groups: Omit<APIOverflowMenuGroup, "_key">[];
  flows: Record<string, DraftFlow>;
}

/** Editor/API data -> database data */
export const toStorableOverflowMenu = (
  menu: Pick<APIOverflowMenuComponent, "groups" | "flows">,
): StorableOverflowMenu => {
  const { groups } = unprefixMenuItemCustomIds({
    groups: structuredClone(menu.groups),
  });
  const cleanGroups = groups.map(({ _key, label, components }) => ({
    label: label || undefined,
    components: components.map(({ _key: _, ...item }) => item),
  }));

  // Drop flows belonging to items that no longer exist
  const keys = new Set(
    getMenuItems({ groups: cleanGroups })
      .map((item) => item.custom_id)
      .filter((key): key is string => !!key),
  );
  const flows = Object.fromEntries(
    Object.entries(menu.flows ?? {}).filter(([key]) => keys.has(key)),
  );

  return { type: OverflowMenuComponentType, groups: cleanGroups, flows };
};

/** Database data -> editor data */
export const fromStorableOverflowMenu = (
  menu: Pick<StorableOverflowMenu, "groups" | "flows">,
  componentId: string | bigint,
): APIOverflowMenuComponent =>
  prefixMenuItemCustomIds(
    {
      type: OverflowMenuComponentType,
      groups: structuredClone(menu.groups),
      flows: menu.flows ?? {},
      custom_id: `p_${componentId}`,
    },
    componentId,
  );
