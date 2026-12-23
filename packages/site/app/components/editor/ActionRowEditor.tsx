import {
  type APIActionRowComponent,
  APICollapsibleItem,
  type APIContainerComponent,
  ButtonStyle,
  ComponentType,
} from "discord-api-types/v10";
import { useTranslation } from "react-i18next";
import type { z } from "zod/v3";
import type { ComponentFoundBackupHook } from "~/api/v1/components.$id.backups";
import type { EditingComponentData } from "~/modals/ComponentEditModal";
import { getQdMessageId } from "~/routes/_index";
import type { ZodAPIMessageActionRowComponent } from "~/types/components";
import type {
  APIComponentInMessageActionRow,
  QueryData,
} from "~/types/QueryData";
import type { CacheManager } from "~/util/cache/CacheManager";
import type { ComponentPath } from "~/util/componentTree";
import { MAX_ACTION_ROW_WIDTH } from "~/util/constants";
import type { DragManager } from "~/util/drag";
import { isComponentsV2 } from "~/util/discord";
import {
  type APIOverflowMenuComponent,
  asOverflowMenu,
  MenuActionItemComponentType,
  MenuActionItemStyle,
  newMenuItemKey,
  OverflowMenuComponentType,
} from "~/util/overflowMenu";
import { getStableKey } from "~/util/text";
import { ButtonSelect } from "../ButtonSelect";
import { useError } from "../Error";
import { IndividualComponentEditor, submitComponent } from "./ComponentEditor";
import { ActionRowDropSlot, ActionRowEmptyDropSlot } from "./DragArea";
import {
  getRowWidth,
  TopLevelComponentEditorContainer,
} from "./TopLevelComponentEditor";

export const getSetEditingComponentProps = ({
  component,
  row,
  componentIndex,
  data,
  setData,
  setEditingComponent,
  setComponent: setComponent_,
}: {
  component: APIComponentInMessageActionRow;
  row: APIActionRowComponent<APIComponentInMessageActionRow>;
  componentIndex: number;
  data: QueryData;
  setData: React.Dispatch<QueryData>;
  setEditingComponent: React.Dispatch<
    React.SetStateAction<EditingComponentData | undefined>
  >;
  setComponent?: EditingComponentData["setComponent"];
}): EditingComponentData => {
  // Allow a custom value so this works without a row
  const setComponent =
    setComponent_ ??
    ((updated) => {
      row.components.splice(componentIndex, 1, updated);
      setData({ ...data });
    });

  return {
    component,
    setComponent,
    submit: async (newComponent, setError) => {
      const withId = { ...newComponent };
      if (
        withId.type === ComponentType.Button &&
        withId.style === ButtonStyle.Link &&
        withId.custom_id
      ) {
        try {
          const url = new URL(withId.url);
          if (url.searchParams.get("dhc-id")) {
            url.searchParams.delete("dhc-id");
          }
          withId.url = url.href;
        } catch {}
      }

      const updated = await submitComponent(withId, setError);
      if (updated) {
        setComponent(updated);

        // Reset state with new component so that subsequent saves
        // without closing the modal will PUT instead of POSTing
        setEditingComponent(
          getSetEditingComponentProps({
            component: updated,
            row,
            componentIndex,
            data,
            setData,
            setEditingComponent,
            // Keep targeting the same place (e.g. a section accessory)
            setComponent: setComponent_,
          }),
        );
        return updated;
      }
      throw Error("Component could not be updated");
    },
  };
};

export const ActionRowEditor: React.FC<{
  message: QueryData["messages"][number];
  component: APIActionRowComponent<APIComponentInMessageActionRow>;
  parent: APIContainerComponent | APICollapsibleItem | undefined;
  index: number;
  path: ComponentPath;
  data: QueryData;
  setData: React.Dispatch<QueryData>;
  setEditingComponent: React.Dispatch<
    React.SetStateAction<EditingComponentData | undefined>
  >;
  componentFoundBackupsHook: ComponentFoundBackupHook;
  drag?: DragManager;
  cache?: CacheManager;
  open?: boolean;
  interactiveComponents?: boolean;
}> = ({
  message,
  component: row,
  parent,
  index: i,
  path,
  data,
  setData,
  setEditingComponent,
  componentFoundBackupsHook,
  drag,
  // cache,
  open,
  interactiveComponents = true,
}) => {
  const { t } = useTranslation();
  const mid = getQdMessageId(message);
  const [error, setError] = useError(t);

  return (
    <TopLevelComponentEditorContainer
      t={t}
      message={message}
      component={row}
      parent={parent}
      index={i}
      path={path}
      data={data}
      setData={setData}
      drag={drag}
      open={open}
    >
      {error}
      <div className="space-y-1">
        {row.components.map((component, ci) => {
          const key = getStableKey(component);
          return (
            <ActionRowDropSlot
              key={key}
              drag={drag}
              dropKey={key}
              row={row}
              rowPath={path}
              onDrop={(isAfter) => {
                drag?.end();
                drag?.onDrop?.(mid, {
                  rowPath: path,
                  index: isAfter ? ci + 1 : ci,
                });
              }}
            >
              <IndividualComponentEditor
                component={component}
                index={ci}
                row={row}
                rowPath={path}
                message={message}
                drag={drag}
                updateRow={() => setData({ ...data })}
                componentFoundBackupsHook={componentFoundBackupsHook}
                onClick={() => {
                  if (
                    (component.type === ComponentType.Button &&
                      component.style !== ButtonStyle.Link &&
                      component.style !== ButtonStyle.Premium) ||
                    component.type === ComponentType.UserSelect ||
                    component.type === ComponentType.RoleSelect ||
                    component.type === ComponentType.MentionableSelect ||
                    component.type === ComponentType.ChannelSelect
                  ) {
                    component.flow = component.flow ?? { actions: [] };
                  } else if (component.type === ComponentType.StringSelect) {
                    component.flows = component.flows ?? {};
                  } else {
                    const menu = asOverflowMenu(component);
                    if (menu) menu.flows = menu.flows ?? {};
                  }
                  setEditingComponent(
                    getSetEditingComponentProps({
                      component,
                      row,
                      componentIndex: ci,
                      data,
                      setData,
                      setEditingComponent,
                    }),
                  );
                }}
              />
            </ActionRowDropSlot>
          );
        })}
        {row.components.length === 0 && (
          <ActionRowEmptyDropSlot
            drag={drag}
            dropKey={`edit-message-${mid}-row-${path.join("-")}-empty`}
            row={row}
            rowPath={path}
            onDrop={() => {
              drag?.end();
              drag?.onDrop?.(mid, { rowPath: path, index: 0 });
            }}
          />
        )}

        <ButtonSelect<ComponentType | "linkButton" | "overflowMenu">
          name="component-type"
          options={
            interactiveComponents
              ? [
                  {
                    label: t("component.2"),
                    value: ComponentType.Button,
                    disabled: getRowWidth(row) >= MAX_ACTION_ROW_WIDTH,
                  },
                  {
                    label: t("linkButton"),
                    value: "linkButton",
                    disabled: getRowWidth(row) >= MAX_ACTION_ROW_WIDTH,
                  },
                  {
                    label: t("component.3"),
                    value: ComponentType.StringSelect,
                    disabled: getRowWidth(row) > 0,
                  },
                  {
                    label: t("component.5"),
                    value: ComponentType.UserSelect,
                    disabled: getRowWidth(row) > 0,
                  },
                  {
                    label: t("component.6"),
                    value: ComponentType.RoleSelect,
                    disabled: getRowWidth(row) > 0,
                  },
                  {
                    label: t("component.7"),
                    value: ComponentType.MentionableSelect,
                    disabled: getRowWidth(row) > 0,
                  },
                  {
                    label: t("component.8"),
                    value: ComponentType.ChannelSelect,
                    disabled: getRowWidth(row) > 0,
                  },
                  // Overflow menus require components V2
                  ...(isComponentsV2(message.data)
                    ? [
                        {
                          label: t(`component.${OverflowMenuComponentType}`),
                          value: "overflowMenu" as const,
                          disabled: getRowWidth(row) >= MAX_ACTION_ROW_WIDTH,
                        },
                      ]
                    : []),
                ]
              : [
                  {
                    label: t("linkButton"),
                    value: "linkButton",
                    disabled: getRowWidth(row) >= MAX_ACTION_ROW_WIDTH,
                  },
                ]
          }
          disabled={getRowWidth(row) >= MAX_ACTION_ROW_WIDTH}
          onValueChange={async (type) => {
            let submitData:
              | z.infer<typeof ZodAPIMessageActionRowComponent>
              | undefined;
            switch (type) {
              case "linkButton": {
                submitData = {
                  type: ComponentType.Button,
                  style: ButtonStyle.Link,
                  url: "https://discohook.app",
                };
                break;
              }
              case ComponentType.Button: {
                submitData = {
                  type,
                  style: ButtonStyle.Primary,
                  custom_id: "",
                };
                break;
              }
              case ComponentType.StringSelect: {
                submitData = {
                  type,
                  custom_id: "",
                  options: [],
                };
                break;
              }
              case ComponentType.UserSelect:
              case ComponentType.RoleSelect:
              case ComponentType.MentionableSelect:
              case ComponentType.ChannelSelect: {
                submitData = {
                  type,
                  custom_id: "",
                };
                break;
              }
              case "overflowMenu": {
                const menu: APIOverflowMenuComponent = {
                  type: OverflowMenuComponentType,
                  groups: [
                    {
                      components: [
                        {
                          type: MenuActionItemComponentType,
                          style: MenuActionItemStyle.Default,
                          label: t("overflowMenu.itemN", { replace: { n: 1 } }),
                          custom_id: newMenuItemKey(),
                        },
                      ],
                    },
                  ],
                  flows: {},
                };
                // Overflow menus are hidden from our component types for now
                submitData = menu as unknown as typeof submitData;
                break;
              }
              default:
                break;
            }
            if (submitData && interactiveComponents) {
              const i =
                row.components.push({
                  ...submitData,
                  _state: "submitting",
                } as unknown as typeof submitData) - 1;
              setData({ ...data });

              const component = await submitComponent(submitData, setError);
              if (component) {
                // setError callback should reasonably handle else state
                row.components.splice(i, 1, component);
                // TODO: remove `_state` so user can edit unsaved component?
              }
              setData({ ...data });
            } else if (submitData) {
              row.components.push(submitData);
              setData({ ...data });
            }
          }}
        >
          {t("addComponent")}
        </ButtonSelect>
      </div>
    </TopLevelComponentEditorContainer>
  );
};
