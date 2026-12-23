import { Collapsible } from "@base-ui/react/collapsible";
import {
  APICollapsibleComponent,
  APICollapsibleItem,
  APIComponentInCollapsibleItem,
  APIComponentInContainer,
  type APIContainerComponent,
  ComponentType,
} from "discord-api-types/v10";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { twJoin, twMerge } from "tailwind-merge";
import type { ComponentFoundBackupHook } from "~/api/v1/components.$id.backups";
import type { EditingComponentData } from "~/modals/ComponentEditModal";
import { type DraftFile, getQdMessageId } from "~/routes/_index";
import type {
  APIMessageTopLevelComponent,
  QueryData,
  WithKey,
} from "~/types/QueryData";
import type { CacheManager } from "~/util/cache/CacheManager";
import type { ComponentPath } from "~/util/componentTree";
import { MAX_COLLAPSIBLE_ITEMS, MAX_TOTAL_COMPONENTS } from "~/util/constants";
import { getBlankComponent } from "~/util/discord";
import type { DragManager } from "~/util/drag";
import { getStableKey } from "~/util/text";
import { Button } from "../Button";
import { ButtonSelect } from "../ButtonSelect";
import { Checkbox } from "../Checkbox";
import { collapsibleStyles } from "../collapsible";
import type { CoolIconsGlyph } from "../icons/CoolIcon";
import { InfoBox } from "../InfoBox";
import { ColorPickerPopoverWithTrigger } from "../pickers/ColorPickerPopover";
import { TextInput } from "../TextInput";
import { ActionRowEditor } from "./ActionRowEditor";
import { decimalToHex } from "./ColorPicker";
import { TopLevelDropSlot, TopLevelEmptyDropSlot } from "./DragArea";
import { EmbedEditorSection } from "./EmbedEditor";
import { FileEditor, FileEditorDud } from "./FileEditor";
import { MediaGalleryEditor } from "./MediaGalleryEditor";
import { SectionEditor } from "./SectionEditor";
import { SeparatorEditor } from "./SeparatorEditor";
import { TextDisplayEditor } from "./TextDisplayEditor";
import {
  getComponentErrors,
  type TopLevelComponentEditorContainerProps,
  TopLevelComponentEditorContainerSummary,
} from "./TopLevelComponentEditor";

export const AutoTopLevelComponentEditor = (
  props: Omit<TopLevelComponentEditorContainerProps, "t"> & {
    component: APIMessageTopLevelComponent;
    setEditingComponent: React.Dispatch<
      React.SetStateAction<EditingComponentData | undefined>
    >;
    files: DraftFile[];
    setFiles?: React.Dispatch<React.SetStateAction<DraftFile[]>>;
    componentFoundBackupsHook: ComponentFoundBackupHook;
    cache: CacheManager | undefined;
    drag?: DragManager;
    cdn?: string;
    interactiveComponents?: boolean;
  },
) => {
  const { component, setEditingComponent, files, setFiles, cdn, ...rest } =
    props;
  switch (component.type) {
    case ComponentType.ActionRow:
      return (
        <ActionRowEditor
          {...rest}
          component={component}
          setEditingComponent={setEditingComponent}
        />
      );
    case ComponentType.Container:
      return (
        <ContainerEditor
          // all props; containers render AutoTopLevelComponentEditor as child
          {...props}
          component={component}
        />
      );
    case ComponentType.Section:
      return (
        <SectionEditor
          {...rest}
          component={component}
          setEditingComponent={setEditingComponent}
          files={files}
          setFiles={setFiles}
          cdn={cdn}
        />
      );
    case ComponentType.TextDisplay:
      return <TextDisplayEditor {...rest} component={component} />;
    case ComponentType.MediaGallery:
      return (
        <MediaGalleryEditor
          {...rest}
          component={component}
          files={files}
          setFiles={setFiles}
          cdn={cdn}
        />
      );
    case ComponentType.Separator:
      return <SeparatorEditor {...rest} component={component} />;
    case ComponentType.File:
      return setFiles ? (
        <FileEditor
          {...rest}
          component={component}
          files={files}
          setFiles={setFiles}
        />
      ) : (
        <FileEditorDud {...rest} component={component} files={files} />
      );
    case ComponentType.Collapsible:
      return (
        <CollapsibleEditor
          // all props; collapsibles render AutoTopLevelComponentEditor as child
          {...props}
          component={component}
        />
      );
    default:
      // always return an Element for type consistency
      return <></>;
  }
};

export const ContainerEditor: React.FC<{
  message: QueryData["messages"][number];
  component: APIContainerComponent;
  parent: APIContainerComponent | APICollapsibleItem | undefined;
  index: number;
  path: ComponentPath;
  data: QueryData;
  setData: React.Dispatch<QueryData>;
  cache: CacheManager | undefined;
  cdn?: string;
  open?: boolean;
  setEditingComponent: React.Dispatch<
    React.SetStateAction<EditingComponentData | undefined>
  >;
  componentFoundBackupsHook: ComponentFoundBackupHook;
  files: DraftFile[];
  setFiles?: React.Dispatch<React.SetStateAction<DraftFile[]>>;
  drag?: DragManager;
  interactiveComponents?: boolean;
  actionsBar?: Partial<
    Record<"up" | "down" | "copy" | "delete", (() => void) | null>
  >;
  allowedChildrenTypes?: ComponentType[];
}> = (props) => {
  const {
    message,
    component: container,
    parent,
    index: i,
    path,
    data,
    setData,
    drag,
    open,
    interactiveComponents,
    actionsBar,
    allowedChildrenTypes,
  } = props;

  const { t } = useTranslation();
  const mid = getQdMessageId(message);
  const errors = getComponentErrors(container);

  const allComponentsCount =
    message.data.components
      ?.map((c) => 1 + ("components" in c ? c.components.length : 0))
      .reduce((a, b) => a + b, 0) ?? 0;

  const addChildOptions = useMemo(() => {
    const options: {
      label: string;
      icon: CoolIconsGlyph;
      value: ComponentType;
    }[] = [
      {
        label: t("content"),
        icon: "Text",
        value: ComponentType.TextDisplay,
      },
      {
        label: t("component.12"),
        icon: "Image_01",
        value: ComponentType.MediaGallery,
      },
      {
        label: t("file"),
        icon: "File_Blank",
        value: ComponentType.File,
      },
      {
        label: t("component.14"),
        icon: "Line_L",
        value: ComponentType.Separator,
      },
      {
        label: t("component.24"),
        icon: "Chevron_Right",
        value: ComponentType.Collapsible,
      },
      {
        label: t("component.1"),
        icon: "Rows",
        value: ComponentType.ActionRow,
      },
    ];
    const types = allowedChildrenTypes ?? [
      ComponentType.TextDisplay,
      ComponentType.MediaGallery,
      ComponentType.File,
      ComponentType.Separator,
      ComponentType.ActionRow,
      ComponentType.Collapsible,
    ];
    return options.filter((o) => types.includes(o.value));
  }, [allowedChildrenTypes, t]);

  return (
    <Collapsible.Root
      className={twJoin(
        "group/top-2 relative overflow-hidden rounded-lg border border-gray-300 bg-gray-100 py-2 pe-2 ps-3 shadow transition-[border-color,border-width] dark:border-gray-700 dark:bg-gray-800",
        container.accent_color != null
          ? "before:absolute before:left-0 before:top-0 before:h-full before:w-1 before:bg-[--accent-color] before:content-['']"
          : undefined,
      )}
      style={{
        // @ts-expect-error
        "--accent-color":
          container.accent_color != null
            ? decimalToHex(container.accent_color)
            : "",
      }}
      defaultOpen={open}
    >
      <TopLevelComponentEditorContainerSummary
        t={t}
        component={container}
        message={message}
        parent={parent}
        index={i}
        path={path}
        data={data}
        setData={setData}
        className={twJoin(
          "rounded-lg bg-gray-100 dark:bg-gray-800 transition-all pe-2",
          "-m-2 group-data-[open]/top-2:mb-0",
          "group-data-[open]/top-2:rounded-b-none",
          "group-data-[open]/top-2:border-b border-gray-300 dark:border-gray-700",
        )}
        triggerClassName="p-2 ps-0"
        drag={drag}
        groupNestLevel={2}
        actionsBar={actionsBar}
      />
      <Collapsible.Panel className={collapsibleStyles.editorPanel}>
        {errors.length > 0 && (
          <InfoBox severity="red" icon="Circle_Warning">
            {errors.map((k) => t(k)).join("\n")}
          </InfoBox>
        )}
        <div className="space-y-2 mt-2">
          <div className="grid gap-2 pl-2">
            <div>
              <Checkbox
                label={t("markSpoiler")}
                checked={container.spoiler ?? false}
                onCheckedChange={(checked) => {
                  container.spoiler = checked;
                  setData({ ...data });
                }}
              />
            </div>
            <ColorPickerPopoverWithTrigger
              t={t}
              value={container.accent_color}
              onValueChange={(color) => {
                container.accent_color = color ?? null;
                setData({ ...data });
              }}
            />
          </div>
          <div className="space-y-1">
            {container.components.map((child, ci) => {
              const key = getStableKey(child as WithKey<typeof child>);
              const childPath = [...path, ci];
              return (
                <TopLevelDropSlot
                  key={key}
                  drag={drag}
                  dropKey={key}
                  destParentType={ComponentType.Container}
                  onDrop={(isAfter) => {
                    drag?.end();
                    drag?.onDrop?.(mid, {
                      path: [...path, isAfter ? ci + 1 : ci],
                    });
                  }}
                >
                  <AutoTopLevelComponentEditor
                    {...props}
                    parent={container}
                    index={ci}
                    path={childPath}
                    component={child}
                    interactiveComponents={interactiveComponents}
                  />
                </TopLevelDropSlot>
              );
            })}
            {container.components.length === 0 && (
              <TopLevelEmptyDropSlot
                drag={drag}
                dropKey={`message-${mid}-container-${i}-empty`}
                destParentType={ComponentType.Container}
                onDrop={() => {
                  drag?.end();
                  drag?.onDrop?.(mid, { path: [...path, 0] });
                }}
              />
            )}
            <div className="flex ms-2">
              <div>
                <ButtonSelect
                  disabled={allComponentsCount >= MAX_TOTAL_COMPONENTS}
                  options={addChildOptions}
                  onValueChange={(value) => {
                    const child = getBlankComponent(value, true);
                    if (child === null) return;
                    container.components.push(child as APIComponentInContainer);
                    setData({ ...data });
                  }}
                >
                  {t("add")}
                </ButtonSelect>
              </div>
            </div>
          </div>
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
};

export const CollapsibleEditor: React.FC<{
  message: QueryData["messages"][number];
  component: APICollapsibleComponent;
  parent: APIContainerComponent | APICollapsibleItem | undefined;
  index: number;
  path: ComponentPath;
  data: QueryData;
  setData: React.Dispatch<QueryData>;
  cache: CacheManager | undefined;
  cdn?: string;
  open?: boolean;
  setEditingComponent: React.Dispatch<
    React.SetStateAction<EditingComponentData | undefined>
  >;
  componentFoundBackupsHook: ComponentFoundBackupHook;
  files: DraftFile[];
  setFiles?: React.Dispatch<React.SetStateAction<DraftFile[]>>;
  drag?: DragManager;
  interactiveComponents?: boolean;
  actionsBar?: Partial<
    Record<"up" | "down" | "copy" | "delete", (() => void) | null>
  >;
  allowedChildrenTypes?: ComponentType[];
}> = (props) => {
  const {
    message,
    component: collapsible,
    parent,
    index: i,
    path,
    data,
    setData,
    drag,
    open,
    interactiveComponents,
    actionsBar,
    allowedChildrenTypes,
  } = props;

  const { t } = useTranslation();
  const mid = getQdMessageId(message);
  const errors = getComponentErrors(collapsible);

  const allComponentsCount =
    message.data.components
      ?.map((c) => 1 + ("components" in c ? c.components.length : 0))
      .reduce((a, b) => a + b, 0) ?? 0;

  const addChildOptions = useMemo(() => {
    const options: {
      label: string;
      icon: CoolIconsGlyph;
      value: ComponentType;
    }[] = [
      {
        label: t("content"),
        icon: "Text",
        value: ComponentType.TextDisplay,
      },
      {
        label: t("component.12"),
        icon: "Image_01",
        value: ComponentType.MediaGallery,
      },
      {
        label: t("file"),
        icon: "File_Blank",
        value: ComponentType.File,
      },
      {
        label: t("component.14"),
        icon: "Line_L",
        value: ComponentType.Separator,
      },
      {
        label: t("component.1"),
        icon: "Rows",
        value: ComponentType.ActionRow,
      },
    ];
    const types = allowedChildrenTypes ?? [
      ComponentType.ActionRow,
      ComponentType.TextDisplay,
      ComponentType.MediaGallery,
      ComponentType.File,
      ComponentType.Separator,
    ];
    return options.filter((o) => types.includes(o.value));
  }, [allowedChildrenTypes, t]);

  return (
    <Collapsible.Root
      className={twJoin(
        "group/top-2 relative overflow-hidden rounded-lg border border-gray-300 bg-gray-100 py-2 pe-2 ps-3 shadow transition-[border-color,border-width] dark:border-gray-700 dark:bg-gray-800",
      )}
      defaultOpen={open}
    >
      <TopLevelComponentEditorContainerSummary
        t={t}
        component={collapsible}
        message={message}
        parent={parent}
        index={i}
        path={path}
        data={data}
        setData={setData}
        className={twJoin(
          "rounded-lg bg-gray-100 dark:bg-gray-800 transition-all pe-2",
          "-m-2 group-data-[open]/top-2:mb-0",
          "group-data-[open]/top-2:rounded-b-none",
        )}
        triggerClassName="p-2 ps-0"
        drag={drag}
        groupNestLevel={2}
        actionsBar={actionsBar}
      />
      <Collapsible.Panel
        className={twMerge(collapsibleStyles.editorPanel, "-mt-2")}
      >
        {errors.length > 0 && (
          <InfoBox severity="red" icon="Circle_Warning">
            {errors.map((k) => t(k)).join("\n")}
          </InfoBox>
        )}
        <div className="space-y-2 mt-2">
          <div className="space-y-1">
            {collapsible.items.map((item, ii) => {
              const key = getStableKey(item as WithKey<typeof item>);
              return (
                <div key={key} className="contents">
                  <EmbedEditorSection
                    name={
                      item.label?.trim() ||
                      t("collapsibleItemN", { replace: { n: ii + 1 } })
                    }
                    className="py-1"
                    // I need to make it so this doesn't show up for initial
                    // state, but it does when the user has added then removed
                    // necessary data. Otherwise people get confused and think
                    // they did something wrong.
                    // hasError={!item.label}
                    // hasWarning={!item.components.length}
                    actionsBar={{
                      up: {
                        hidden: ii === 0,
                        onClick() {
                          collapsible.items.splice(ii, 1);
                          collapsible.items.splice(ii - 1, 0, item);
                          setData({ ...data });
                        },
                      },
                      down: {
                        hidden: ii + 1 >= collapsible.items.length,
                        onClick() {
                          collapsible.items.splice(ii, 1);
                          collapsible.items.splice(ii + 1, 0, item);
                          setData({ ...data });
                        },
                      },
                      copy: {
                        hidden: true,
                        onClick() {},
                        // hidden: collapsible.items.length >= MAX_COLLAPSIBLE_ITEMS,
                        // onClick() {
                        //   // TODO: proper clone of nested components
                        //   // const newItem = structuredClone(item);
                        //   // setData({ ...data });
                        // },
                      },
                      delete: {
                        onClick() {
                          collapsible.items.splice(ii, 1);
                          setData({ ...data });
                        },
                      },
                    }}
                  >
                    <div className="space-y-2 mt-2">
                      <div className="grid gap-2 pl-2">
                        <div>
                          <TextInput
                            label={t("label")}
                            value={item.label ?? ""}
                            maxLength={100}
                            className="w-full"
                            required
                            onChange={(e) => {
                              item.label = e.currentTarget.value;
                              setData({ ...data });
                            }}
                          />
                        </div>
                        <div>
                          <TextInput
                            label={t("description")}
                            value={item.description ?? ""}
                            maxLength={100}
                            className="w-full"
                            onChange={(e) => {
                              item.description =
                                e.currentTarget.value || undefined;
                              setData({ ...data });
                            }}
                          />
                        </div>
                        <div>
                          <Checkbox
                            label={t("collapsibleDefaultOpen")}
                            checked={item.expanded ?? false}
                            onCheckedChange={(checked) => {
                              item.expanded = checked;
                              setData({ ...data });
                            }}
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        {item.components.map((child, ci) => {
                          const key = getStableKey(
                            child as WithKey<typeof child>,
                          );
                          const childPath = [...path, ii, ci];
                          return (
                            <TopLevelDropSlot
                              key={key}
                              drag={drag}
                              dropKey={key}
                              destParentType={ComponentType.Collapsible}
                              onDrop={(isAfter) => {
                                drag?.end();
                                drag?.onDrop?.(mid, {
                                  path: [...path, ii, isAfter ? ci + 1 : ci],
                                });
                              }}
                            >
                              <AutoTopLevelComponentEditor
                                {...props}
                                parent={item}
                                index={ci}
                                path={childPath}
                                component={child}
                                interactiveComponents={interactiveComponents}
                              />
                            </TopLevelDropSlot>
                          );
                        })}
                      </div>
                      {item.components.length === 0 && (
                        <TopLevelEmptyDropSlot
                          drag={drag}
                          dropKey={`message-${mid}-collapsible-${i}-item-${ii}-empty`}
                          destParentType={ComponentType.Collapsible}
                          onDrop={() => {
                            drag?.end();
                            drag?.onDrop?.(mid, { path: [...path, ii, 0] });
                          }}
                        />
                      )}
                      <div className="flex ms-2">
                        <div>
                          <ButtonSelect
                            disabled={
                              allComponentsCount >= MAX_TOTAL_COMPONENTS
                            }
                            options={addChildOptions}
                            onValueChange={(value) => {
                              const child = getBlankComponent(value, true);
                              if (child === null) return;
                              item.components.push(
                                child as APIComponentInCollapsibleItem,
                              );
                              setData({ ...data });
                            }}
                          >
                            {t("add")}
                          </ButtonSelect>
                        </div>
                      </div>
                    </div>
                  </EmbedEditorSection>
                  {ii + 1 >= collapsible.items.length ? null : (
                    <hr className="border border-gray-500/20" />
                  )}
                </div>
              );
            })}
            <div className="flex ms-2">
              <div>
                <Button
                  disabled={collapsible.items.length >= MAX_COLLAPSIBLE_ITEMS}
                  onClick={() => {
                    if (collapsible.items.length >= MAX_COLLAPSIBLE_ITEMS) {
                      return;
                    }
                    const item: APICollapsibleItem = {
                      label: t("collapsibleItemDefaultLabel"),
                      components: [],
                    };
                    collapsible.items.push(item);
                    setData({ ...data });
                  }}
                >
                  {t("addCollapsibleItem")}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
};
