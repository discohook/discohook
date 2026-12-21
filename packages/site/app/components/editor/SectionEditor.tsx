import {
  type APIContainerComponent,
  type APISectionComponent,
  ButtonStyle,
  ComponentType,
} from "discord-api-types/v10";
import { useTranslation } from "react-i18next";
import { twJoin } from "tailwind-merge";
import type { ComponentFoundBackupHook } from "~/api/v1/components.$id.backups";
import type { EditingComponentData } from "~/modals/ComponentEditModal";
import type { SetDraftFile } from "~/modals/UploadFileModal";
import type { DraftFile } from "~/routes/_index";
import type { APIButtonComponent, QueryData } from "~/types/QueryData";
import type { CacheManager } from "~/util/cache/CacheManager";
import type { ComponentPath } from "~/util/componentTree";
import { MAX_TOTAL_COMPONENTS_CHARACTERS } from "~/util/constants";
import type { DragManager } from "~/util/drag";
import { asOverflowMenu } from "~/util/overflowMenu";
import { Button } from "../Button";
import { Checkbox } from "../Checkbox";
import { useError } from "../Error";
import { FileOrUrlInput } from "../FileOrUrlInput";
import { CoolIcon } from "../icons/CoolIcon";
import { TextArea } from "../TextArea";
import { TextInput } from "../TextInput";
import { getSetEditingComponentProps } from "./ActionRowEditor";
import { IndividualComponentEditor } from "./ComponentEditor";
import { TopLevelComponentEditorContainer } from "./TopLevelComponentEditor";

export const SectionEditor: React.FC<{
  message: QueryData["messages"][number];
  component: APISectionComponent;
  parent: APIContainerComponent | undefined;
  index: number;
  path: ComponentPath;
  data: QueryData;
  setData: React.Dispatch<QueryData>;
  cache?: CacheManager;
  cdn?: string;
  open?: boolean;
  setEditingComponent: React.Dispatch<
    React.SetStateAction<EditingComponentData | undefined>
  >;
  componentFoundBackupsHook: ComponentFoundBackupHook;
  files: DraftFile[];
  setFiles?: SetDraftFile;
  drag?: DragManager;
}> = ({
  message,
  component: section,
  parent,
  index: i,
  path,
  data,
  setData,
  cache,
  cdn,
  open,
  setEditingComponent,
  componentFoundBackupsHook,
  files,
  setFiles,
  drag,
}) => {
  const { t } = useTranslation();
  const [error] = useError(t);

  const { accessory } = section;
  const accessoryMenu = asOverflowMenu(accessory);
  const removeAccessory = () => {
    const siblings = (parent ?? message.data).components;
    if (!siblings) {
      console.log("Could not resolve sibling container to splice into");
      return;
    }
    siblings.splice(i, 1, {
      id: section.id,
      type: ComponentType.TextDisplay,
      content: section.components.map((t) => t.content).join("\n"),
    });
    setData({ ...data });
  };

  return (
    <TopLevelComponentEditorContainer
      t={t}
      message={message}
      component={section}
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
        {section.components.map((component, ci) => {
          if (component.type !== ComponentType.TextDisplay) return null;

          return (
            <div key={String(component.id ?? ci)} className="flex gap-2">
              <div className="grow">
                <TextArea
                  label={t("content")}
                  className="w-full"
                  key={`${component.type}-${component.id ?? ci}`}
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
              <div className="flex flex-col mt-4 text-lg">
                <button
                  type="button"
                  className={twJoin(
                    "disabled:cursor-not-allowed disabled:text-muted disabled:dark:text-muted-dark",
                  )}
                  disabled={section.components.length <= 1}
                  title={t("delete")}
                  onClick={() => {
                    section.components = section.components.filter(
                      (_, i) => i !== ci,
                    );
                    setData({ ...data });
                  }}
                >
                  <CoolIcon icon="Trash_Full" className="leading-none" />
                </button>
                <button
                  type="button"
                  className={twJoin(
                    "disabled:cursor-not-allowed disabled:text-muted disabled:dark:text-muted-dark",
                  )}
                  disabled={section.components.length >= 3}
                  title={t("addText")}
                  onClick={() => {
                    section.components.splice(ci + 1, 0, {
                      type: ComponentType.TextDisplay,
                      content: "",
                    });
                    setData({ ...data });
                  }}
                >
                  <CoolIcon icon="Chat_Add" className="leading-none" />
                </button>
              </div>
            </div>
          );
        })}
        {section.components.length === 0 ? (
          <Button
            onClick={() => {
              section.components = [
                ...section.components,
                { type: ComponentType.TextDisplay, content: "" },
              ];
              setData({ ...data });
            }}
            discordstyle={ButtonStyle.Secondary}
          >
            <CoolIcon icon="Chat_Add" /> {t("addText")}
          </Button>
        ) : null}
        <div>
          <div className="flex">
            <p className="my-auto text-sm font-medium cursor-default truncate">
              {t("accessory")} –{" "}
              {t(
                accessory.type === ComponentType.Button &&
                  accessory.style === ButtonStyle.Link
                  ? "linkButton"
                  : `component.${accessory.type}`,
              )}
            </p>
            <button
              type="button"
              onClick={removeAccessory}
              className="ms-auto my-auto text-base"
            >
              <CoolIcon icon="Trash_Full" />
            </button>
          </div>
          {accessoryMenu ? (
            <div>
              <IndividualComponentEditor
                // Overflow menus are hidden from our component types for now
                component={accessoryMenu as unknown as APIButtonComponent}
                index={0}
                actionsBar={{ up: null, down: null, copy: null, delete: null }}
                componentFoundBackupsHook={componentFoundBackupsHook}
                row={{
                  type: ComponentType.ActionRow,
                  components: [accessoryMenu as unknown as APIButtonComponent],
                }}
                updateRow={(row) => {
                  if (!row) return;

                  const component = row.components[0];
                  section.accessory = {
                    ...component,
                  } as unknown as typeof section.accessory;
                  setData({ ...data });
                }}
                onClick={() => {
                  accessoryMenu.flows = accessoryMenu.flows ?? {};
                  const asComponent =
                    accessoryMenu as unknown as APIButtonComponent;
                  setEditingComponent(
                    getSetEditingComponentProps({
                      component: asComponent,
                      row: {
                        type: ComponentType.ActionRow,
                        components: [asComponent],
                      },
                      componentIndex: 0,
                      data,
                      setData,
                      setEditingComponent,
                      setComponent(component) {
                        section.accessory =
                          component as unknown as typeof section.accessory;
                        setData({ ...data });
                      },
                    }),
                  );
                }}
              />
            </div>
          ) : accessory.type === ComponentType.Button ? (
            <div>
              <IndividualComponentEditor
                component={accessory}
                index={0}
                actionsBar={{ up: null, down: null, copy: null, delete: null }}
                componentFoundBackupsHook={componentFoundBackupsHook}
                row={{
                  type: ComponentType.ActionRow,
                  components: [accessory],
                }}
                updateRow={(row) => {
                  if (!row) return;

                  const component = row.components[0] as typeof accessory;
                  section.accessory = { ...component };
                  setData({ ...data });
                }}
                onClick={() => {
                  const button = accessory as APIButtonComponent;
                  if (
                    button.style !== ButtonStyle.Link &&
                    button.style !== ButtonStyle.Premium
                  ) {
                    button.flow = button.flow ?? { actions: [] };
                  }
                  setEditingComponent(
                    getSetEditingComponentProps({
                      component: button,
                      row: {
                        type: ComponentType.ActionRow,
                        components: [button],
                      },
                      componentIndex: 0,
                      data,
                      setData,
                      setEditingComponent,
                      setComponent(component) {
                        section.accessory = component as APIButtonComponent;
                        setData({ ...data });
                      },
                    }),
                  );
                }}
              />
            </div>
          ) : accessory.type === ComponentType.Thumbnail ? (
            <div className="space-y-1">
              <div className="w-full truncate">
                <FileOrUrlInput
                  t={t}
                  value={accessory.media.url}
                  onChange={(value) => {
                    accessory.media = { url: value };
                    setData({ ...data });
                  }}
                  message={message}
                  refreshData={() => setData({ ...data })}
                  files={files}
                  setFiles={setFiles}
                  required
                  cdn={cdn}
                  gifPrompt
                />
              </div>
              {accessory.media.url ? (
                <>
                  <TextInput
                    label={t("description")}
                    className="w-full"
                    value={accessory.description ?? ""}
                    maxLength={1024}
                    onChange={({ currentTarget }) => {
                      accessory.description = currentTarget.value || null;
                      setData({ ...data });
                    }}
                  />
                  <Checkbox
                    label={t("markSpoiler")}
                    checked={accessory.spoiler ?? false}
                    onCheckedChange={(checked) => {
                      accessory.spoiler = checked;
                      setData({ ...data });
                    }}
                  />
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </TopLevelComponentEditorContainer>
  );
};
