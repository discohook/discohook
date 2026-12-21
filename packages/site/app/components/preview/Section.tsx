import { type APISectionComponent, ComponentType } from "discord-api-types/v10";
import { twJoin } from "tailwind-merge";
import type { SetImageModalData } from "~/modals/ImageModal";
import type { APIAttachment } from "~/types/QueryData-raw";
import type { CacheManager } from "~/util/cache/CacheManager";
import { asOverflowMenu } from "~/util/overflowMenu";
import { PreviewButton, PreviewOverflowMenu } from "./ActionRow";
import { getImageUri } from "./Embed";
import { PreviewTextDisplay } from "./TextDisplay";

export const PreviewSection: React.FC<{
  component: APISectionComponent;
  attachments?: APIAttachment[];
  cache: CacheManager | undefined;
  setImageModalData?: SetImageModalData;
}> = ({ component, attachments, cache, setImageModalData }) => {
  const accessoryMenu = asOverflowMenu(component.accessory);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex gap-3 justify-between">
        <div
          className={twJoin(
            "flex flex-col gap-y-1",
            component.components.length === 1 &&
              component.accessory.type !== ComponentType.Thumbnail
              ? "justify-center"
              : undefined,
          )}
        >
          {component.components.map((child, i) =>
            child.type === ComponentType.TextDisplay ? (
              <PreviewTextDisplay key={i} component={child} cache={cache} />
            ) : (
              <></>
            ),
          )}
        </div>
        <div
          className={twJoin(
            "flex items-start min-w-0",
            component.accessory.type === ComponentType.Button
              ? "max-w-[calc(50%_-_0.75rem)]"
              : undefined,
          )}
        >
          {component.accessory.type === ComponentType.Thumbnail ? (
            <div
              className={twJoin(
                "[--thumbnail-size:85px] aspect-square rounded-lg overflow-auto",
                "h-[--thumbnail-size] max-h-[--thumbnail-size] max-w-[--thumbnail-size] w-[--thumbnail-size]",
              )}
            >
              <div className="flex flex-auto [flex-flow:row_nowrap] h-full w-full">
                <button
                  type="button"
                  className="contents"
                  onClick={() => {
                    if (
                      setImageModalData &&
                      // re-enforce type check, this should never be false
                      component.accessory.type === ComponentType.Thumbnail
                    ) {
                      setImageModalData({
                        images: [
                          {
                            url: getImageUri(
                              component.accessory.media.url,
                              attachments,
                            ),
                            alt: component.accessory.description ?? undefined,
                          },
                        ],
                        startIndex: 0,
                      });
                    }
                  }}
                >
                  <img
                    className="block max-h-inherit m-auto w-[170px] h-full cursor-pointer object-cover"
                    src={getImageUri(
                      component.accessory.media.url,
                      attachments,
                    )}
                    alt=""
                  />
                </button>
              </div>
            </div>
          ) : accessoryMenu ? (
            <PreviewOverflowMenu data={accessoryMenu} />
          ) : component.accessory.type === ComponentType.Button ? (
            <PreviewButton data={component.accessory} />
          ) : null}
        </div>
      </div>
    </div>
  );
};
