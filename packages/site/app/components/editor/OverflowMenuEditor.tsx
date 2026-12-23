import { ButtonStyle } from "discord-api-types/v10";
import type React from "react";
import { Trans } from "react-i18next";
import { Link } from "react-router";
import { twJoin } from "tailwind-merge";
import type { EditingFlowData } from "~/modals/FlowEditModal";
import type { TFunction } from "~/types/i18next";
import type { CacheManager } from "~/util/cache/CacheManager";
import {
  type APIMenuActionItemComponent,
  type APIOverflowMenuComponent,
  type APIOverflowMenuGroup,
  getMenuItemKey,
  getMenuItems,
  isLinkMenuItem,
  MAX_MENU_ACTION_ITEM_DESCRIPTION_LENGTH,
  MAX_MENU_ACTION_ITEM_LABEL_LENGTH,
  MAX_MENU_ACTION_ITEM_URL_LENGTH,
  MAX_OVERFLOW_MENU_GROUP_LABEL_LENGTH,
  MAX_OVERFLOW_MENU_GROUPS,
  MAX_OVERFLOW_MENU_ITEMS,
  MenuActionItemComponentType,
  MenuActionItemStyle,
  newMenuItemKey,
} from "~/util/overflowMenu";
import { getStableKey } from "~/util/text";
import { Button } from "../Button";
import { Checkbox } from "../Checkbox";
import { CoolIcon } from "../icons/CoolIcon";
import { linkClassName } from "../preview/Markdown";
import { TextInput } from "../TextInput";
import { PopoutEmojiPicker } from "./EmojiPicker";

const ActionsBar: React.FC<{
  up?: () => void;
  down?: () => void;
  copy?: () => void;
  remove?: () => void;
}> = ({ up, down, copy, remove }) => (
  <div className="ms-auto text-lg space-x-2.5 rtl:space-x-reverse my-auto shrink-0">
    <button type="button" className={up ? "" : "hidden"} onClick={up}>
      <CoolIcon icon="Chevron_Up" />
    </button>
    <button type="button" className={down ? "" : "hidden"} onClick={down}>
      <CoolIcon icon="Chevron_Down" />
    </button>
    <button type="button" className={copy ? "" : "hidden"} onClick={copy}>
      <CoolIcon icon="Copy" />
    </button>
    <button type="button" className={remove ? "" : "hidden"} onClick={remove}>
      <CoolIcon icon="Trash_Full" />
    </button>
  </div>
);

const swap = <T,>(array: T[], from: number, to: number) => {
  const [item] = array.splice(from, 1);
  array.splice(to, 0, item);
};

const itemStyleButtons = [
  {
    style: MenuActionItemStyle.Default,
    discordstyle: ButtonStyle.Secondary,
  },
  { style: MenuActionItemStyle.Danger, discordstyle: ButtonStyle.Danger },
  { style: MenuActionItemStyle.Link, discordstyle: ButtonStyle.Secondary },
] as const;

const MenuItemEditor: React.FC<{
  t: TFunction;
  menu: APIOverflowMenuComponent;
  group: APIOverflowMenuGroup;
  item: APIMenuActionItemComponent;
  index: number;
  canAddItem: boolean;
  update: () => void;
  cache?: CacheManager;
  setEditingFlow: React.Dispatch<
    React.SetStateAction<EditingFlowData | undefined>
  >;
}> = ({
  t,
  menu,
  group,
  item,
  index,
  canAddItem,
  update,
  cache,
  setEditingFlow,
}) => {
  const isLink = isLinkMenuItem(item);
  const previewText = item.label || item.emoji?.name;

  return (
    <details className="group/menu-item pb-2 -my-1" open>
      <summary className="group-open/menu-item:mb-2 transition-[margin] marker:content-none marker-none flex text-base text-gray-600 dark:text-gray-400 font-semibold cursor-default select-none">
        <CoolIcon
          icon="Chevron_Right"
          className="group-open/menu-item:rotate-90 me-2 my-auto transition-transform"
        />
        <span className="truncate">
          {t(previewText ? "overflowMenu.itemN_text" : "overflowMenu.itemN", {
            replace: { n: index + 1, text: previewText },
          })}
        </span>
        <ActionsBar
          up={
            index === 0
              ? undefined
              : () => {
                  swap(group.components, index, index - 1);
                  update();
                }
          }
          down={
            index === group.components.length - 1
              ? undefined
              : () => {
                  swap(group.components, index, index + 1);
                  update();
                }
          }
          copy={
            canAddItem
              ? () => {
                  const { _key, ...cloned } = structuredClone(item);
                  if (!isLinkMenuItem(cloned)) {
                    // The copy gets its own flow
                    const key = newMenuItemKey();
                    const sourceKey = item.custom_id
                      ? getMenuItemKey(item.custom_id)
                      : undefined;
                    if (sourceKey && menu.flows?.[sourceKey]) {
                      menu.flows[key] = structuredClone(menu.flows[sourceKey]);
                    }
                    cloned.custom_id = key;
                  }
                  group.components.splice(index + 1, 0, cloned);
                  update();
                }
              : undefined
          }
          remove={() => {
            group.components.splice(index, 1);
            if (group.components.length === 0) {
              // Groups must contain at least one item
              menu.groups = menu.groups.filter((g) => g !== group);
            }
            update();
          }}
        />
      </summary>
      <div className="space-y-2 mb-2">
        <div className="flex items-center gap-2">
          <div>
            <p className="text-sm cursor-default font-medium">{t("emoji")}</p>
            <PopoutEmojiPicker
              cache={cache}
              emoji={item.emoji}
              emojis={cache ? cache.emoji.getAll() : []}
              setEmoji={(emoji) => {
                item.emoji = emoji;
                update();
              }}
            />
          </div>
          <div className="grow">
            <TextInput
              label={t("label")}
              className="w-full"
              value={item.label ?? ""}
              maxLength={MAX_MENU_ACTION_ITEM_LABEL_LENGTH}
              onInput={(e) => {
                item.label = e.currentTarget.value;
                update();
              }}
              required
            />
          </div>
          <div className="mt-4.5">
            <Checkbox
              label={t("disabled")}
              checked={item.disabled ?? false}
              onCheckedChange={(checked) => {
                item.disabled = checked || undefined;
                update();
              }}
            />
          </div>
        </div>
        <TextInput
          label={t("description")}
          className="w-full"
          value={item.description ?? ""}
          maxLength={MAX_MENU_ACTION_ITEM_DESCRIPTION_LENGTH}
          onInput={(e) => {
            item.description = e.currentTarget.value || undefined;
            update();
          }}
        />
        <div>
          <p className="text-sm font-medium cursor-default">{t("style")}</p>
          <div className="grid gap-1 grid-cols-3">
            {itemStyleButtons.map(({ style, discordstyle }) => {
              const selected =
                (item.style ?? MenuActionItemStyle.Default) === style;
              return (
                <Button
                  key={`menu-item-style-${style}`}
                  className="min-h-0 h-7 !px-2 !min-w-0 !text-sm"
                  discordstyle={discordstyle}
                  onClick={() => {
                    if (style === item.style) return;
                    item.style = style;
                    if (style === MenuActionItemStyle.Link) {
                      item.custom_id = undefined;
                      item.url = item.url ?? "";
                    } else {
                      item.url = undefined;
                      item.custom_id = item.custom_id ?? newMenuItemKey();
                    }
                    update();
                  }}
                >
                  <span className="flex items-center gap-1">
                    {selected ? <CoolIcon icon="Check" /> : null}
                    {style === MenuActionItemStyle.Link ? (
                      <CoolIcon icon="External_Link" />
                    ) : null}
                    {t(`overflowMenu.itemStyle.${style}`)}
                  </span>
                </Button>
              );
            })}
          </div>
        </div>
        {isLink ? (
          <TextInput
            label={t("url")}
            type="url"
            className="w-full"
            value={item.url ?? ""}
            maxLength={MAX_MENU_ACTION_ITEM_URL_LENGTH}
            onInput={({ currentTarget }) => {
              item.url = currentTarget.value;
              update();
            }}
            required
          />
        ) : (
          <div>
            <p className="text-sm font-medium cursor-default">
              <Trans
                t={t}
                i18nKey="flowLink"
                components={[
                  <Link
                    key="0"
                    to="/guide/getting-started/flows"
                    target="_blank"
                    className={twJoin(linkClassName, "cursor-pointer")}
                  />,
                ]}
              />
            </p>
            <Button
              onClick={() => {
                if (!item.custom_id) item.custom_id = newMenuItemKey();
                const key = getMenuItemKey(item.custom_id);
                const flows = menu.flows ?? {};
                let flow = flows[key];
                if (!flow) {
                  flow = { actions: [] };
                  flows[key] = flow;
                  menu.flows = flows;
                  update();
                }

                setEditingFlow({
                  flow,
                  setFlow: (newFlow) => {
                    flows[key] = newFlow;
                    menu.flows = flows;
                    update();
                  },
                });
              }}
            >
              {t("editFlow")}
            </Button>
          </div>
        )}
      </div>
    </details>
  );
};

export const OverflowMenuEditForm: React.FC<{
  t: TFunction;
  component: APIOverflowMenuComponent;
  setComponent: (component: APIOverflowMenuComponent) => void;
  cache?: CacheManager;
  setEditingFlow: React.Dispatch<
    React.SetStateAction<EditingFlowData | undefined>
  >;
  backupsWarningButton?: React.ReactNode;
}> = ({
  t,
  component: menu,
  setComponent,
  cache,
  setEditingFlow,
  backupsWarningButton,
}) => {
  const update = () => setComponent(menu);
  const totalItems = getMenuItems(menu).length;
  const canAddItem = totalItems < MAX_OVERFLOW_MENU_ITEMS;
  const newItem = (): APIMenuActionItemComponent => ({
    type: MenuActionItemComponentType,
    style: MenuActionItemStyle.Default,
    label: t("overflowMenu.itemN", { replace: { n: totalItems + 1 } }),
    custom_id: newMenuItemKey(),
  });

  return (
    <div className="space-y-2">
      <p className="text-sm text-muted dark:text-muted-dark">
        {t("overflowMenu.limits", {
          replace: {
            groups: MAX_OVERFLOW_MENU_GROUPS,
            items: MAX_OVERFLOW_MENU_ITEMS,
          },
        })}
      </p>
      {backupsWarningButton}
      {menu.groups.map((group, gi) => (
        <details
          key={getStableKey(group)}
          className="group/menu-group rounded-lg p-2 bg-gray-100 dark:bg-gray-800 border border-gray-300 dark:border-gray-700"
          open
        >
          <summary className="group-open/menu-group:mb-2 transition-[margin] marker:content-none marker-none flex text-base text-gray-600 dark:text-gray-400 font-semibold cursor-default select-none">
            <CoolIcon
              icon="Chevron_Right"
              className="group-open/menu-group:rotate-90 me-2 my-auto transition-transform"
            />
            <span className="truncate">
              {t(
                group.label
                  ? "overflowMenu.groupN_text"
                  : "overflowMenu.groupN",
                {
                  replace: { n: gi + 1, text: group.label },
                },
              )}
            </span>
            <ActionsBar
              up={
                gi === 0
                  ? undefined
                  : () => {
                      swap(menu.groups, gi, gi - 1);
                      update();
                    }
              }
              down={
                gi === menu.groups.length - 1
                  ? undefined
                  : () => {
                      swap(menu.groups, gi, gi + 1);
                      update();
                    }
              }
              remove={
                menu.groups.length <= 1
                  ? undefined
                  : () => {
                      menu.groups.splice(gi, 1);
                      update();
                    }
              }
            />
          </summary>
          <div className="space-y-2">
            <TextInput
              label={t("overflowMenu.groupLabel")}
              className="w-full"
              value={group.label ?? ""}
              placeholder={t("overflowMenu.groupLabelPlaceholder")}
              maxLength={MAX_OVERFLOW_MENU_GROUP_LABEL_LENGTH}
              onInput={(e) => {
                group.label = e.currentTarget.value || undefined;
                update();
              }}
            />
            <div className="pt-1">
              {group.components.map((item, ii) => (
                <MenuItemEditor
                  key={getStableKey(item)}
                  t={t}
                  menu={menu}
                  group={group}
                  item={item}
                  index={ii}
                  canAddItem={canAddItem}
                  update={update}
                  cache={cache}
                  setEditingFlow={setEditingFlow}
                />
              ))}
            </div>
            <Button
              discordstyle={ButtonStyle.Secondary}
              disabled={!canAddItem}
              onClick={() => {
                group.components.push(newItem());
                update();
              }}
            >
              {t("overflowMenu.addItem")}
            </Button>
          </div>
        </details>
      ))}
      <Button
        disabled={!canAddItem || menu.groups.length >= MAX_OVERFLOW_MENU_GROUPS}
        onClick={() => {
          menu.groups.push({ components: [newItem()] });
          update();
        }}
      >
        {t("overflowMenu.addGroup")}
      </Button>
    </div>
  );
};
