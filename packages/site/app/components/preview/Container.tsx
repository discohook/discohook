import { Collapsible } from "@base-ui/react";
import {
  type APICollapsibleComponent,
  type APICollapsibleItem,
  type APIContainerComponent,
  ComponentType,
} from "discord-api-types/v10";
import { useState } from "react";
import { twJoin, twMerge } from "tailwind-merge";
import type { SetImageModalData } from "~/modals/ImageModal";
import type { APIMessageTopLevelComponent } from "~/types/QueryData";
import type { APIAttachment } from "~/types/QueryData-raw";
import type { CacheManager } from "~/util/cache/CacheManager";
import { decimalToHex } from "../editor/ColorPicker";
import { CoolIcon } from "../icons/CoolIcon";
import { PreviewActionRow } from "./ActionRow";
import { PreviewFile } from "./File";
import { PreviewMediaGallery } from "./MediaGallery";
import { PreviewSection } from "./Section";
import { PreviewSeparator } from "./Separator";
import { PreviewTextDisplay } from "./TextDisplay";

export interface TopLevelComponentPreviewProps {
  component: APIMessageTopLevelComponent;
  attachments?: APIAttachment[];
  cache: CacheManager | undefined;
  setImageModalData?: SetImageModalData;
  cdn?: string;
  parent?: APIContainerComponent;
  hasAfterSibling?: boolean;
}

export const AutoTopLevelComponentPreview = (
  props: TopLevelComponentPreviewProps,
) => {
  const { component } = props;
  switch (component.type) {
    case ComponentType.ActionRow:
      return <PreviewActionRow component={component} />;
    case ComponentType.Container:
      return <PreviewContainer {...props} component={component} />;
    case ComponentType.File:
      return <PreviewFile {...props} component={component} />;
    case ComponentType.MediaGallery:
      return <PreviewMediaGallery {...props} component={component} />;
    case ComponentType.Section:
      return <PreviewSection {...props} component={component} />;
    case ComponentType.Separator:
      return <PreviewSeparator component={component} />;
    case ComponentType.TextDisplay:
      return <PreviewTextDisplay {...props} component={component} />;
    case ComponentType.Collapsible:
      return <PreviewCollapsible {...props} component={component} />;
    default:
      return <></>;
  }
};

export const PreviewContainer: React.FC<{
  component: APIContainerComponent;
  attachments?: APIAttachment[];
  cache: CacheManager | undefined;
  setImageModalData?: SetImageModalData;
  cdn?: string;
}> = (props) => {
  const { component: container } = props;
  return (
    <div>
      <div
        data-type={container.type}
        className={twJoin(
          "rounded-lg flex flex-col grow gap-y-2 p-4 overflow-hidden",
          "dark:text-gray-100 bg-white dark:bg-background-secondary-dark",
          "rounded-lg border border-[#E2E2E4] dark:border-[#434349]",
          "group/parent relative",
          // accent color
          container.accent_color != null
            ? [
                "before:content-[''] before:bg-[--accent-color] before:h-full",
                "before:absolute before:left-0 before:top-0 before:w-1",
              ]
            : undefined,
        )}
        style={{
          // @ts-expect-error
          "--accent-color":
            container.accent_color != null
              ? decimalToHex(container.accent_color)
              : "",
          maxWidth: 520,
        }}
      >
        {container.components.map((component, ci) => (
          <AutoTopLevelComponentPreview
            key={`container-child-${ci}`}
            {...props}
            component={component}
            parent={container}
            hasAfterSibling={container.components.length > ci + 1}
          />
        ))}
      </div>
    </div>
  );
};

// I decided to put collapsibles in the Container file to avoid a circular
// import since it requires AutoTopLevelComponentPreview

const PreviewCollapsibleItem: React.FC<{
  item: APICollapsibleItem;
  attachments?: APIAttachment[];
  cache: CacheManager | undefined;
  setImageModalData?: SetImageModalData;
  cdn?: string;
  hasAfterSibling?: boolean;
  index?: number;
}> = (props) => {
  const { item } = props;
  const [open, setOpen] = useState(item.expanded ?? false);
  return (
    <Collapsible.Root
      open={open}
      onOpenChange={setOpen}
      className={twMerge(
        "py-2",
        props.index === 0 ? "pt-0" : "",
        props.hasAfterSibling
          ? "border-b border-border-normal dark:border-border-normal-dark"
          : "pb-0",
      )}
    >
      <Collapsible.Trigger className="flex items-center w-full gap-x-2 gap-y-2 text-start">
        <div>
          <p className="font-medium text-sm">{item.label}</p>
          {item.description ? (
            <p className="font-normal text-muted dark:text-muted-dark text-xs">
              {item.description}
            </p>
          ) : null}
        </div>
        <div className="ms-auto">
          <CoolIcon
            icon="Chevron_Right"
            className={twJoin(
              "text-lg leading-none block",
              open ? "rotate-90" : "rotate-0",
            )}
          />
        </div>
      </Collapsible.Trigger>
      <Collapsible.Panel className="pt-2">
        {item.components.map((component, ci) => (
          <AutoTopLevelComponentPreview
            key={`collapsible-child-${ci}`}
            {...props}
            component={component}
          />
        ))}
      </Collapsible.Panel>
    </Collapsible.Root>
  );
};

export const PreviewCollapsible: React.FC<{
  component: APICollapsibleComponent;
  attachments?: APIAttachment[];
  cache: CacheManager | undefined;
  setImageModalData?: SetImageModalData;
  cdn?: string;
  parent?: APIContainerComponent;
  hasAfterSibling?: boolean;
}> = (props) => {
  const { component: collapsible } = props;
  return (
    <div
      data-type={collapsible.type}
      className={twJoin(
        // We probably could do this with pure TW/CSS via group/parent
        !props.parent
          ? [
              "rounded-lg flex flex-col grow p-4 overflow-hidden",
              "dark:text-gray-100 bg-white dark:bg-background-secondary-dark",
              "rounded-lg border border-[#E2E2E4] dark:border-[#434349]",
              "group/parent relative",
            ]
          : [],
      )}
    >
      {collapsible.items.map((item, ii) => (
        <PreviewCollapsibleItem
          key={`collapsible-item-${item.label}-${ii}`}
          item={item}
          hasAfterSibling={
            collapsible.items.length > ii + 1 || !!props.hasAfterSibling
          }
          index={ii}
          {...props}
        />
      ))}
    </div>
  );
};
