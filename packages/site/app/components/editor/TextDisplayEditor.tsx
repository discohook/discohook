import {
  APICollapsibleItem,
  type APIContainerComponent,
  type APISectionAccessoryComponent,
  type APITextDisplayComponent,
  ButtonStyle,
  ComponentType,
} from "discord-api-types/v10";
import { useTranslation } from "react-i18next";
import type { APIButtonComponent, QueryData } from "~/types/QueryData";
import type { CacheManager } from "~/util/cache/CacheManager";
import type { ComponentPath } from "~/util/componentTree";
import { MAX_TOTAL_COMPONENTS_CHARACTERS } from "~/util/constants";
import type { DragManager } from "~/util/drag";
import {
  type APIOverflowMenuComponent,
  isOverflowMenu,
  MenuActionItemComponentType,
  MenuActionItemStyle,
  newMenuItemKey,
  OverflowMenuComponentType,
} from "~/util/overflowMenu";
import { ButtonSelect } from "../ButtonSelect";
import { useError } from "../Error";
import { TextArea } from "../TextArea";
import { submitComponent } from "./ComponentEditor";
import { TopLevelComponentEditorContainer } from "./TopLevelComponentEditor";

export const TextDisplayEditor: React.FC<{
  message: QueryData["messages"][number];
  component: APITextDisplayComponent;
  parent: APIContainerComponent | APICollapsibleItem | undefined;
  index: number;
  path: ComponentPath;
  data: QueryData;
  setData: React.Dispatch<QueryData>;
  cache?: CacheManager;
  drag?: DragManager;
  open?: boolean;
  interactiveComponents?: boolean;
}> = ({
  message,
  component,
  parent,
  index: i,
  path,
  data,
  setData,
  cache,
  drag,
  open,
  interactiveComponents = true,
}) => {
  const { t } = useTranslation();
  const [error, setError] = useError(t);

  return (
    <TopLevelComponentEditorContainer
      t={t}
      message={message}
      component={component}
      parent={parent}
      index={i}
      path={path}
      data={data}
      setData={setData}
      drag={drag}
      open={open}
    >
      {error}
      <div className="space-y-2">
        <div>
          <TextArea
            label={t("content")}
            className="w-full"
            maxLength={MAX_TOTAL_COMPONENTS_CHARACTERS}
            required
            value={component.content}
            markdown="full"
            cache={cache}
            onChange={({ currentTarget }) => {
              component.content = currentTarget.value;
              setData({ ...data });
            }}
          />
        </div>
        <div>
          <p className="text-sm font-medium cursor-default">{t("accessory")}</p>
          <ButtonSelect<"button" | "linkButton" | "thumbnail" | "overflowMenu">
            options={[
              ...(interactiveComponents
                ? [
                    {
                      label: t("component.2"),
                      icon: "Mouse",
                      value: "button",
                    } as const,
                    {
                      label: t(`component.${OverflowMenuComponentType}`),
                      icon: "More_Horizontal",
                      value: "overflowMenu",
                    } as const,
                  ]
                : []),
              {
                label: t("linkButton"),
                icon: "External_Link",
                value: "linkButton",
              },
              {
                label: t("component.11"),
                icon: "Image_01",
                value: "thumbnail",
              },
            ]}
            onValueChange={async (value) => {
              const parentChildren =
                parent?.components ?? message.data.components;
              if (!parentChildren) {
                console.log(
                  "Could not resolve sibling container to splice into",
                );
                return;
              }
              let accessory:
                | APISectionAccessoryComponent
                | APIOverflowMenuComponent
                | undefined;
              switch (value) {
                case "button":
                  accessory = {
                    type: ComponentType.Button,
                    style: ButtonStyle.Primary,
                    custom_id: "",
                  };
                  break;
                case "linkButton":
                  accessory = {
                    type: ComponentType.Button,
                    style: ButtonStyle.Link,
                    url: "https://discohook.app",
                  };
                  break;
                case "thumbnail":
                  accessory = {
                    type: ComponentType.Thumbnail,
                    media: { url: "" },
                  };
                  break;
                case "overflowMenu":
                  accessory = {
                    type: OverflowMenuComponentType,
                    groups: [
                      {
                        components: [
                          {
                            type: MenuActionItemComponentType,
                            style: MenuActionItemStyle.Default,
                            label: t("overflowMenu.itemN", {
                              replace: { n: 1 },
                            }),
                            custom_id: newMenuItemKey(),
                          },
                        ],
                      },
                    ],
                    flows: {},
                  };
                  break;
                default:
                  break;
              }

              const setAccessory = (
                accessory: (
                  | APISectionAccessoryComponent
                  | APIOverflowMenuComponent
                ) & { _state?: string },
              ) => {
                parentChildren.splice(i, 1, {
                  type: ComponentType.Section,
                  components: [component],
                  // Overflow menus are hidden from our component types for now
                  accessory: accessory as APISectionAccessoryComponent,
                });
                setData({ ...data });
              };

              if (accessory) {
                if (
                  (isOverflowMenu(accessory) ||
                    accessory.type === ComponentType.Button) &&
                  interactiveComponents
                ) {
                  // loading indicator
                  setAccessory({ ...accessory, _state: "submitting" });

                  const accessoryComponent = (await submitComponent(
                    accessory as APIButtonComponent,
                    setError,
                  )) as
                    | APIButtonComponent
                    | APIOverflowMenuComponent
                    | undefined;
                  if (accessoryComponent) {
                    // setError callback should reasonably handle else state
                    setAccessory(accessoryComponent);
                  }
                } else {
                  setAccessory(accessory);
                }
              }
            }}
          >
            {t("addAccessory")}
          </ButtonSelect>
        </div>
      </div>
    </TopLevelComponentEditorContainer>
  );
};
