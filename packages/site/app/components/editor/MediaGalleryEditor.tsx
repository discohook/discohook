import {
  APICollapsibleItem,
  type APIContainerComponent,
  type APIMediaGalleryComponent,
  ButtonStyle,
} from "discord-api-types/v10";
import { useTranslation } from "react-i18next";
import type { SetDraftFile } from "~/modals/UploadFileModal";
import { type DraftFile, getQdMessageId } from "~/routes/_index";
import type { QueryData } from "~/types/QueryData";
import type { CacheManager } from "~/util/cache/CacheManager";
import type { ComponentPath } from "~/util/componentTree";
import { MAX_GALLERY_ITEMS } from "~/util/constants";
import type { DragManager } from "~/util/drag";
import { Button } from "../Button";
import { Checkbox } from "../Checkbox";
import { useError } from "../Error";
import { FileOrUrlInput } from "../FileOrUrlInput";
import { CoolIcon } from "../icons/CoolIcon";
import { TextInput } from "../TextInput";
import { EmbedEditorSection } from "./EmbedEditor";
import { TopLevelComponentEditorContainer } from "./TopLevelComponentEditor";

export const MediaGalleryEditor: React.FC<{
  message: QueryData["messages"][number];
  component: APIMediaGalleryComponent;
  parent: APIContainerComponent | APICollapsibleItem | undefined;
  index: number;
  path: ComponentPath;
  data: QueryData;
  setData: React.Dispatch<QueryData>;
  files: DraftFile[];
  setFiles?: SetDraftFile;
  drag?: DragManager;
  cache?: CacheManager;
  open?: boolean;
  cdn?: string;
}> = ({
  message,
  component: gallery,
  parent,
  index: i,
  path,
  data,
  setData,
  files,
  setFiles,
  drag,
  open,
  cdn,
}) => {
  const { t } = useTranslation();
  const mid = getQdMessageId(message);
  const [error] = useError(t);

  return (
    <TopLevelComponentEditorContainer
      t={t}
      message={message}
      component={gallery}
      parent={parent}
      index={i}
      path={path}
      data={data}
      setData={setData}
      drag={drag}
      open={open}
    >
      {error}
      <div>
        {gallery.items.map((item, itemI) => (
          <div key={`message-${mid}-gallery-${i}-item-${itemI}`}>
            <EmbedEditorSection
              name={t("mediaItemN", { replace: { n: itemI + 1 } })}
              open={open}
              className="px-0"
              actionsBar={{
                up: {
                  hidden: itemI === 0,
                  onClick: () => {
                    gallery.items.splice(itemI, 1);
                    gallery.items.splice(itemI - 1, 0, item);
                    setData({ ...data });
                  },
                },
                down: {
                  hidden:
                    itemI === gallery.items.length - 1 ||
                    gallery.items.length >= MAX_GALLERY_ITEMS,
                  onClick: () => {
                    gallery.items.splice(itemI, 1);
                    gallery.items.splice(itemI + 1, 0, item);
                    setData({ ...data });
                  },
                },
                copy: {
                  hidden: gallery.items.length >= MAX_GALLERY_ITEMS,
                  onClick: () => {
                    gallery.items.splice(itemI, 0, structuredClone(item));
                    setData({ ...data });
                  },
                },
                delete: {
                  onClick: () => {
                    gallery.items.splice(itemI, 1);
                    setData({ ...data });
                  },
                },
              }}
            >
              <div className="w-full truncate">
                <FileOrUrlInput
                  t={t}
                  message={message}
                  refreshData={() => setData({ ...data })}
                  files={files}
                  setFiles={setFiles}
                  value={item.media.url}
                  onChange={(url) => {
                    item.media.url = url;
                    setData({ ...data });
                  }}
                  allowedExtensions="*"
                  cdn={cdn}
                  gifPrompt
                />
              </div>
              {item.media.url ? (
                <>
                  <TextInput
                    label={t("description")}
                    className="w-full"
                    value={item.description ?? ""}
                    maxLength={1024}
                    onChange={({ currentTarget }) => {
                      item.description = currentTarget.value || null;
                      setData({ ...data });
                    }}
                  />
                  <Checkbox
                    label={t("markSpoiler")}
                    checked={item.spoiler ?? false}
                    onCheckedChange={(checked) => {
                      item.spoiler = checked;
                      setData({ ...data });
                    }}
                  />
                </>
              ) : null}
            </EmbedEditorSection>
            {itemI < gallery.items.length - 1 ? (
              <hr className="border border-gray-500/20" />
            ) : null}
          </div>
        ))}
        <Button
          // className="-mt-2"
          onClick={() => {
            gallery.items.push({ media: { url: "" } });
            setData({ ...data });
          }}
          discordstyle={ButtonStyle.Primary}
          disabled={gallery.items.length >= 10}
        >
          <CoolIcon icon="Add_Plus" /> {t("addMedia")}
        </Button>
      </div>
    </TopLevelComponentEditorContainer>
  );
};
