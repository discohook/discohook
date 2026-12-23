import type {
  APIMessageComponentEmoji,
  APISelectMenuDefaultValue,
  APISelectMenuOption,
  ButtonStyle,
  ChannelFlags,
  ChannelType,
  ComponentType,
  MenuActionItemStyle,
  MessageFlags,
  OverwriteType,
  RESTPostAPIChannelMessageJSONBody,
  SelectMenuDefaultValueType,
  ThreadAutoArchiveDuration,
} from "discord-api-types/v10";
import type { flowActions, flows } from "../schema/schema.js";
import type { QueryData } from "./backups.js";

export interface StorableButtonWithCustomId {
  type: ComponentType.Button;
  style:
    | ButtonStyle.Primary
    | ButtonStyle.Secondary
    | ButtonStyle.Success
    | ButtonStyle.Danger;
  flowId: string;
  label?: string;
  emoji?: APIMessageComponentEmoji;
  disabled?: boolean;
}

export type StorableButtonWithCustomIdResolved = Omit<
  StorableButtonWithCustomId,
  "flowId"
> & {
  flow: DraftFlow;
};

export interface StorableButtonWithUrl {
  type: ComponentType.Button;
  style: ButtonStyle.Link;
  label?: string;
  emoji?: APIMessageComponentEmoji;
  url: string;
  disabled?: boolean;
}

export interface StorableButtonWithSkuId {
  type: ComponentType.Button;
  style: ButtonStyle.Premium;
  sku_id: string;
  disabled?: boolean;
}

export interface StorableMenuActionItemWithCustomIdResolved {
  type: ComponentType.MenuActionItem;
  style: MenuActionItemStyle.Default | MenuActionItemStyle.Danger;
  label: string;
  emoji?: APIMessageComponentEmoji;
  disabled?: boolean;
  description?: string;
  flow: DraftFlow;
}

export interface StorableStringSelect {
  type: ComponentType.StringSelect;
  // Considering: this could be reduced by automatically assigning flow
  // IDs to be option values (and vice versa) - so the submitted value
  // tells the application which flow to execute. The only holdoff on this
  // is that, when users are able to have a `maxValue > 1`, they will need
  // to be able to conveniently refer to option values
  flowIds: Record<string, string>;
  options: APISelectMenuOption[];
  placeholder?: string;
  minValues?: number;
  maxValues?: number;
  disabled?: boolean;
}

export type StorableStringSelectResolved = Omit<
  StorableStringSelect,
  "flowIds"
> & {
  /**
   * I'm thinking when we allow minValues > 1 for string selects, we enforce
   * just one flow per select, perhaps keyed "base" or with an empty string.
   */
  flows: Record<string, DraftFlow>;
};

export interface StorableAutopopulatedSelect {
  type:
    | ComponentType.UserSelect
    | ComponentType.RoleSelect
    | ComponentType.MentionableSelect
    | ComponentType.ChannelSelect;
  flowId: string;
  placeholder?: string;
  minValues?: number;
  maxValues?: number;
  defaultValues?: APISelectMenuDefaultValue<SelectMenuDefaultValueType>[];
  disabled?: boolean;
}

export type StorableAutopopulatedSelectResolved = Omit<
  StorableAutopopulatedSelect,
  "flowId"
> & {
  flow: DraftFlow;
};

/**
 * Overflow menus are still in preview, so the version of discord-api-types
 * that we use doesn't know about them yet. Once it does, these can be swapped
 * for `ComponentType.OverflowMenu` and `ComponentType.MenuActionItem`.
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

export interface APIMenuActionItemComponent {
  type: MenuActionItemComponentType;
  id?: number;
  /**
   * Required for non-link items. When sent to Discord this is always
   * `p_{component id}:{key}` so that the bot can resolve both the stored
   * component and which of its items was clicked.
   */
  custom_id?: string;
  label: string;
  style?: MenuActionItemStyle;
  description?: string;
  /** Required for link items */
  url?: string;
  emoji?: APIMessageComponentEmoji;
  disabled?: boolean;
}

export interface APIOverflowMenuGroup {
  /** Shown as a header above the group's items */
  label?: string;
  components: APIMenuActionItemComponent[];
}

export interface APIOverflowMenuComponent {
  type: OverflowMenuComponentType;
  id?: number;
  groups: APIOverflowMenuGroup[];
}

export interface StorableOverflowMenuResolved {
  type: OverflowMenuComponentType;
  /**
   * Items here keep only their key as `custom_id` (no `p_{id}:` prefix) since
   * the component ID is already known from the row.
   */
  groups: APIOverflowMenuGroup[];
  /** Keyed by item key, like string select flows are keyed by option value */
  flows: Record<string, DraftFlow>;
}

/** @deprecated draft components (with rich flow data) are now stored directly in the database - 1/2026 */
export type StorableComponent =
  | StorableButtonWithCustomId
  | StorableButtonWithUrl
  | StorableButtonWithSkuId
  | StorableStringSelect
  | StorableAutopopulatedSelect;

export type DraftComponent =
  | StorableButtonWithCustomIdResolved
  | StorableButtonWithUrl
  | StorableButtonWithSkuId
  | StorableStringSelectResolved
  | StorableAutopopulatedSelectResolved
  | StorableMenuActionItemWithCustomIdResolved;

export type Flow = typeof flows.$inferSelect & {
  actions: DBFlowAction[];
};

export interface DraftFlow {
  name?: string | null;
  actions: FlowAction[];
}

export type DBFlowAction = typeof flowActions.$inferSelect;

export enum FlowActionType {
  /** Do nothing */
  Dud = 0,
  /** Sleep for a predefined amount of time */
  Wait = 1,
  /** Ensure that a condition is true before proceeding */
  Check = 2,
  /** Halt execution and optionally attempt to send a simple error message */
  Stop = 11,
  /** Set a variable for use in a later action */
  SetVariable = 9,
  /** Add a role to the invoking member */
  AddRole = 3,
  /** Remove a role from the invoking member */
  RemoveRole = 4,
  /** Toggle a role for the invoking member */
  ToggleRole = 5,
  /** Send a custom message as the bot */
  SendMessage = 6,
  /** Send a custom message as a webhook */
  SendWebhookMessage = 7,
  /** Send a custom message using raw data (no backup) */
  SendRawMessage = 12,
  /** Create a new thread */
  CreateThread = 8,
  /** Add a user to a thread without sending a message */
  AddThreadMember = 13,
  /** Remove a user from a thread */
  RemoveThreadMember = 14,
  /** Delete a message with ID `messageId` */
  DeleteMessage = 10,
  // /** Show a custom modal to the user */
  // SendModal,
  /** Create a regular guild channel */
  CreateChannel = 15,
  /** Edit guild channel details */
  // ModifyChannel = 16,
  // DeleteChannel = 17, // very dangerous!
  EditChannelPermissions = 18,
}

export interface FlowActionBase {
  type: FlowActionType;
}

export interface FlowActionDud extends FlowActionBase {
  type: FlowActionType.Dud;
}

export interface FlowActionWait extends FlowActionBase {
  type: FlowActionType.Wait;
  seconds: number;
}

export enum FlowActionCheckFunctionType {
  /** All conditions must be true. */
  And = 0,
  /** One or more conditions must be true. */
  Or = 1,
  /** Exactly one condition must be true. */
  // Xor = 2,
  /** All conditions must be false, a.k.a. NOR. */
  Not = 3,
  /** The provided element A must be contained in array B. */
  In = 4,
  /** The provided element A must equal element B. */
  Equals = 5,
  // We should support numbers before adding support for gt/lt
  // Less,
  // Greater,
  // Sum,
}

export interface FlowActionCheck extends FlowActionBase {
  type: FlowActionType.Check;
  function: FlowActionCheckFunction;
  then: FlowAction[];
  else: FlowAction[];
}

export interface FlowActionCheckFunctionConditional {
  type:
    | FlowActionCheckFunctionType.And
    | FlowActionCheckFunctionType.Or
    | FlowActionCheckFunctionType.Not;
  conditions: FlowActionCheckFunction[];
}

export interface FlowActionCheckFunctionIn {
  type: FlowActionCheckFunctionType.In;
  element: AnonymousVariable;
  array: AnonymousVariable;
}

export interface FlowActionCheckFunctionEquals {
  type: FlowActionCheckFunctionType.Equals;
  a: AnonymousVariable;
  b: AnonymousVariable;
  /** Whether to use loose equality (==) */
  loose?: boolean;
}

export type FlowActionCheckFunction =
  | FlowActionCheckFunctionConditional
  | FlowActionCheckFunctionIn
  | FlowActionCheckFunctionEquals;

export enum FlowActionSetVariableType {
  /** A static variable is a value that does not change. */
  Static = 0,
  /**
   * An adaptive variable is calculated based on the return value of the
   * previous action. If the previous action was a `SendMessage` and the
   * adaptive variable value is `channel_id`, then the resolved value of
   * this variable will be the channel ID of the message that was sent.
   */
  Adaptive = 1,
  /** Resolves the value of a previous variable. */
  Get = 2,
}

export interface FlowActionSetVariable extends FlowActionBase {
  type: FlowActionType.SetVariable;
  varType?: FlowActionSetVariableType;
  name: string;
  value: string | boolean;
}

export type AnonymousVariable = Pick<
  FlowActionSetVariable,
  "varType" | "value"
>;

export interface FlowActionAddRole extends FlowActionBase {
  type: FlowActionType.AddRole;
  roleId: string;
}

export interface FlowActionRemoveRole extends FlowActionBase {
  type: FlowActionType.RemoveRole;
  roleId: string;
}

export interface FlowActionToggleRole extends FlowActionBase {
  type: FlowActionType.ToggleRole;
  roleId: string;
}

export interface FlowActionSendMessage extends FlowActionBase {
  type: FlowActionType.SendMessage;
  backupId: string;
  backupMessageIndex?: number | null;
  response?: boolean;
  flags?: MessageFlags;
}

export interface FlowActionSendWebhookMessage extends FlowActionBase {
  type: FlowActionType.SendWebhookMessage;
  webhookId: string;
  backupId: string;
  backupMessageIndex?: number | null;
  flags?: MessageFlags;
}

export interface FlowActionSendRawMessage extends FlowActionBase {
  type: FlowActionType.SendRawMessage;
  webhookId?: string;
  channelId?: string;
  message: QueryData["messages"][number]["data"];
  flags?: MessageFlags;
}

export interface FlowActionCreateThread extends FlowActionBase {
  type: FlowActionType.CreateThread;
  channel: AnonymousVariable;
  name: string;
  autoArchiveDuration?: ThreadAutoArchiveDuration;
  rateLimitPerUser?: number;
  // Text/voice/... only
  // messageId?: string;
  threadType?: ChannelType.PublicThread | ChannelType.PrivateThread;
  invitable?: boolean;
  // Forum/media only
  message?: RESTPostAPIChannelMessageJSONBody;
  appliedTags?: string[];
}

export interface FlowActionAddThreadMember extends FlowActionBase {
  type: FlowActionType.AddThreadMember;
  thread: AnonymousVariable;
  users: AnonymousVariable[];
}

export interface FlowActionRemoveThreadMember extends FlowActionBase {
  type: FlowActionType.RemoveThreadMember;
  thread: AnonymousVariable;
  users: AnonymousVariable[];
}

export interface FlowActionCreateChannel extends FlowActionBase {
  type: FlowActionType.CreateChannel;
  channel_type:
    | ChannelType.GuildText
    | ChannelType.GuildVoice
    | ChannelType.GuildStageVoice
    | ChannelType.GuildForum
    | ChannelType.GuildMedia
    | ChannelType.GuildAnnouncement;
  name: string;
  /** Text, Announcement, Forum, Media */
  topic?: string;

  /** Text, Voice, Stage, Forum, Media */
  rate_limit_per_user?: number;
  // Forum, Media
  // available_tags, default_reaction_emoji, default_sort_order
  // i want a good, versatile/automatic picker system for this; user can enter
  // a static position *or* they can say "1 place below #general" for example
  // position?: number;
  /** Text, Voice, Announcement, Stage, Forum, Media */
  parent_id?: AnonymousVariable;
  /** Text, Voice, Announcement, Stage, Forum */
  nsfw?: boolean;
  /** Text, Voice, Announcement, Forum, Media */
  flags?: ChannelFlags;
}

export interface FlowActionEditChannelPermissions extends FlowActionBase {
  type: FlowActionType.EditChannelPermissions;
  channel: AnonymousVariable;
  overwrite_id: AnonymousVariable;
  overwrite_type?: OverwriteType;

  allow?: string;
  deny?: string;
}

export interface FlowActionDeleteMessage extends FlowActionBase {
  type: FlowActionType.DeleteMessage;
}

export interface FlowActionStop extends FlowActionBase {
  type: FlowActionType.Stop;
  message?: Pick<RESTPostAPIChannelMessageJSONBody, "content" | "flags">;
}

export type FlowAction =
  | FlowActionDud
  | FlowActionWait
  | FlowActionCheck
  | FlowActionSetVariable
  | FlowActionAddRole
  | FlowActionRemoveRole
  | FlowActionToggleRole
  | FlowActionSendMessage
  | FlowActionSendWebhookMessage
  | FlowActionSendRawMessage
  | FlowActionCreateThread
  | FlowActionAddThreadMember
  | FlowActionRemoveThreadMember
  | FlowActionCreateChannel
  | FlowActionEditChannelPermissions
  | FlowActionDeleteMessage
  | FlowActionStop;
