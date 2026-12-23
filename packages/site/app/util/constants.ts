import { ButtonStyle, ComponentType } from "discord-api-types/v10";
import {
  LinkEmbedStrategy,
  type LinkQueryData,
  type QueryData,
} from "~/types/QueryData";

export const WEBHOOK_TOKEN_RE = /^[\w-]+$/;

export const WEBHOOK_PATH_RE =
  /^\/api(?:\/v\d+)?\/webhooks\/(\d+)\/([\w-]+)(?:\?thread_id=(\d+))?$/;

export const WEBHOOK_URL_RE =
  /^https?:\/\/(?:www\.|ptb\.|canary\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/(\d+)\/([\w-]+)(?:\?thread_id=(\d+))?$/;

export const MESSAGE_REF_RE =
  /^(?:https:\/\/(?:www\.|ptb\.|canary\.)?discord(?:app)?\.com\/channels\/(\d+)\/(\d+)\/)?(\d+)$/;

export const FLUXER_WEBHOOK_URL_RE =
  /^https:\/\/api\.fluxer\.app(?:\/v\d+)?\/webhooks\/(\d+)\/([\w-]+)$/;

// export const escapeRegex = (pattern: RegExp) =>
//   pattern.source.replace(/[.*+?^${}()|\[\]\\]/g, "\\$&");

export const INDEX_MESSAGE: QueryData["messages"][number] = {
  data: {
    content: [
      "Hey, welcome to <:discohook:736648398081622016> **Discohook**! The easiest way to personalize your Discord server.",
      "",
      "There's more info below if you want to read it. When you're ready, create a new message in the editor (on the left), or you can play around with the default message.",
      "",
      "_ _",
    ].join("\n"),
    embeds: [
      {
        title: "What is this?",
        description: [
          "At its core, Discohook is a simple message designer. You can use it to send fully customizable messages to your Discord server with the use of [webhooks](https://support.discord.com/hc/en-us/articles/228383668).",
        ].join("\n"),
        fields: [
          {
            name: "Discohook Utils - complementary bot",
            value:
              "You can [invite our bot here](https://discohook.app/bot). In case you recognize that name, Discohook [merged with Discohook Utils](https://discohook.app/guide/deprecated/migrate-utils) in 2024. If you have Discobot in your server, invite Discohook Utils instead for all future use.",
          },
        ],
        color: 0x58b9ff,
      },
      {
        title: "Get started",
        description: [
          "- To send your first webhook message, click **Add Webhook** at the top left of the editor.",
          "\n",
          "- You'll be prompted to put in the URL of a ",
          "webhook you have already created, or make a new one on the spot with **Create Webhook**.",
          "\n",
          " - If you create a new webhook with this button, ",
          "you'll be able to add buttons to your message as well.",
          "\n",
          "- Finish up by clicking **Add Webhook** inside the prompt.",
          "\n",
          " - You should now see your webhook name & avatar at the top of the editor. ",
          "If you would like to edit this webhook, click the pencil icon. ",
          "To change the name/avatar for just one message, use the **Profile** section of the editor.",
          "\n",
          "- Now click **Send**. Choose which messages you would like to send with your webhook ",
          "(they are all enabled by default).",
        ].join(""),
        color: 0x58b9ff,
      },
    ],
    components: [
      {
        type: ComponentType.ActionRow,
        components: [
          {
            type: ComponentType.Button,
            style: ButtonStyle.Link,
            label: "Support Server",
            url: "https://discohook.app/discord",
          },
          {
            type: ComponentType.Button,
            style: ButtonStyle.Link,
            label: "Invite Bot",
            url: "https://discohook.app/bot",
          },
        ],
      },
    ],
  },
};

export const INDEX_FAILURE_MESSAGE: QueryData["messages"][number] = {
  data: {
    content:
      "The data you loaded this page with was invalid. If you're a developer, [check out the schema](https://github.com/discohook/discohook/blob/main/packages/site/app/types/QueryData.ts). If you need help, [join the support server](https://discohook.app/discord).",
  },
};

export const LINK_INDEX_EMBED: LinkQueryData["embed"] = {
  data: {
    strategy: LinkEmbedStrategy.Link,
    provider: {
      name: "For Deluxe Eyes Only",
      url: "https://discohook.app/donate",
    },
    title: "Where am I?",
    description: [
      "Welcome to the super special Discohook link preview editor! Deluxe members are able to leverage this page to create beautiful embeds or containers that they can use anywhere on Discord. They can even include videos!",
      "",
      "To save your preview and get posting, type a name in the box on the left, then click Save. Copy your link with the Copy Link button.",
    ].join("\n"),
    color: 0x58b9ff,
  },
};

export const LINK_INDEX_FAILURE_EMBED: LinkQueryData["embed"] = {
  data: {
    description: INDEX_FAILURE_MESSAGE.data.content ?? undefined,
  },
};

// Components
export const MAX_V1_ROWS = 5;
export const MAX_ACTION_ROW_WIDTH = 5;
export const MAX_GALLERY_ITEMS = 10;
export const MAX_COLLAPSIBLE_ITEMS = 10;
export const MAX_OVERFLOW_MENU_GROUPS = 8;
export const MAX_TOTAL_OVERFLOW_MENU_ACTIONS = 8;
export const MAX_TOTAL_COMPONENTS = 40;
export const MAX_TOTAL_COMPONENTS_CHARACTERS = 4000;

// Attachments
// as of september 3 2026
// https://docs.discord.com/developers/change-log#default-file-upload-limit-increase
export const MAX_FILE_SIZE_DEFAULT = 20 * 1024 * 1024;
// export const MAX_FILE_SIZE_TIER_1 = MAX_FILE_SIZE_DEFAULT;
export const MAX_FILE_SIZE_TIER_2 = 50 * 1024 * 1024;
export const MAX_FILE_SIZE_TIER_3 = 100 * 1024 * 1024;
// doesn't properly exist yet
// export const MAX_FILE_SIZE_PURCHASED = 250 * 1024 * 1024;
