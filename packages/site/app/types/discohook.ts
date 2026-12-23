import { z } from "zod/v3";
import {
  type QueryData,
  ZodQueryDataMessage,
  ZodQueryDataTarget,
} from "./QueryData";

const ZodQueryDataMessageNoId = ZodQueryDataMessage.omit({ _id: true });

export const ZodDiscohookBackup = z.object({
  id: z.onumber(),
  name: z.string(),
  messages: ZodQueryDataMessageNoId.array(),
  targets: ZodQueryDataTarget.array().default(() => []),
  schedule: z
    .object({
      cron: z.string(),
      timezone: z.ostring(),
    })
    .optional(),
});

export type DiscohookBackup = z.infer<typeof ZodDiscohookBackup>;

// const x: { version: number; backups: DiscohookBackup[] } =

// https://github.com/discohook/site/blob/main/modules/database/backup/types/ExportData.ts

export type MessageData = QueryData["messages"][number]["data"];

export type DiscohookBackupExportDataWithBackups =
  | {
      version: 3;
      backups: {
        name: string;
        webhookUrl?: string;
        message: MessageData;
      }[];
    }
  | {
      version: 4;
      backups: {
        name: string;
        webhookUrl?: string;
        messages: MessageData[];
      }[];
    }
  | {
      version: 5;
      backups: {
        name: string;
        messages: MessageData[];
        target: {
          url?: string;
          message?: string;
        };
      }[];
    }
  | {
      version: 6;
      backups: {
        name: string;
        messages: QueryData["messages"];
        target: {
          url?: string;
        };
      }[];
    }
  | {
      version: 7;
      backups: Pick<DiscohookBackup, "name" | "messages" | "targets">[];
    }
  | {
      version: 8;
      backups: Omit<DiscohookBackup, "id">[];
    };

export type DiscohookBackupExportData =
  | {
      version: 1;
      name: string;
      // camel case version of MessageData
      message: Record<string, unknown>;
    }
  | {
      version: 2;
      name: string;
      message: MessageData;
    }
  | DiscohookBackupExportDataWithBackups;
