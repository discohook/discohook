import type { APIOverflowMenuComponent } from "discord-api-types/v10";
import { AuthorType } from "./Message.client";

export const PreviewOverflowMenu: React.FC<{
  data: APIOverflowMenuComponent;
  // onClick?: React.ButtonHTMLAttributes<HTMLButtonElement>["onClick"];
  authorType?: AuthorType;
  // cache?: CacheManager;
  // t?: TFunction;
}> = ({ data, authorType }) => {
  const nonSendable = authorType
    ? authorType < AuthorType.ApplicationWebhook
    : undefined;

  return <p>Placeholder</p>;
};
