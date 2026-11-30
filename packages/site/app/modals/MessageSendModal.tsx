import { Dialog } from "@base-ui/react/dialog";
import { isLinkButton } from "discord-api-types/utils/v10";
import {
  type APIWebhook,
  ButtonStyle,
  ComponentType,
  RESTJSONErrorCodes,
} from "discord-api-types/v10";
import { useEffect, useReducer, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { twJoin } from "tailwind-merge";
import { apiUrl, BRoutes } from "~/api/routing";
import { Button } from "~/components/Button";
import { getSetEditingComponentProps } from "~/components/editor/ActionRowEditor";
import type { SetErrorFunction } from "~/components/Error";
import { CoolIcon } from "~/components/icons/CoolIcon";
import { Twemoji } from "~/components/icons/Twemoji";
import { type DraftFile, getQdMessageId } from "~/routes/_index";
import type { FluxerAPIWebhookWithoutUser } from "~/types/fluxer";
import type { TFunction } from "~/types/i18next";
import type {
  APIButtonComponentWithURL,
  APIComponentInMessageActionRow,
  APIMessageTopLevelComponent,
  QueryData,
  SetQueryData,
} from "~/types/QueryData";
import {
  type QueryDataTarget,
  type TargetBot,
  type TargetFluxerWebhook,
  TargetType,
} from "~/types/QueryData-raw";
import type { CacheManager } from "~/util/cache/CacheManager";
import { MESSAGE_REF_RE } from "~/util/constants";
import { isActionRow } from "~/util/discord";
import type { DiscordWebhookProxySchema } from "~/util/discord/alt-hosts";
import { useSafeFetcher } from "~/util/loader";
import { getMessageDisplayName } from "~/util/message";
import { submitMessage, type SubmitMessageResult } from "~/util/submitMessage";
import type { action as ApiAuditLogAction } from "../api/v1/log.webhooks.$webhookId.$webhookToken.messages.$messageId";
import { MessageSendResultModal } from "./MessageSendResultModal";
import {
  DialogHeader,
  DialogPortal,
  Modal,
  ModalFooter,
  type ModalProps,
} from "./Modal";
import { ListTarget } from "./TargetAddModal";

const countSelected = (data: Record<string, boolean>) =>
  Object.values(data).filter((v) => v).length;

export const useMessageSubmissionManager = (
  t: TFunction,
  data: QueryData,
  setData: React.Dispatch<QueryData>,
  files?: Record<string, DraftFile[]>,
  setError?: SetErrorFunction,
) => {
  const [sending, setSending] = useState(false);
  const auditLogFetcher = useSafeFetcher<typeof ApiAuditLogAction>({
    onError: setError,
  });

  // Reset sending state if we have been sending for over 2 minutes.
  // It is likely at this point that something has gone wrong. This would be
  // better if instead we had a fetch timeout that cascaded back to this
  // function, but this will do for now.
  useEffect(() => {
    if (sending) {
      const timeout = setTimeout(() => {
        setSending(false);
      }, 120_000);
      return () => clearTimeout(timeout);
    }
  }, [sending]);

  type MessagesData = Record<
    string,
    { result?: SubmitMessageResult; enabled: boolean }
  >;
  const [messages, updateMessages] = useReducer(
    (d: MessagesData, partialD: MessagesData) => ({
      ...d,
      ...partialD,
    }),
    {},
  );

  const [showingResult, setShowingResult] = useState<SubmitMessageResult>();
  const resultModal = (
    <MessageSendResultModal
      open={!!showingResult}
      setOpen={() => setShowingResult(undefined)}
      result={showingResult}
    />
  );

  const submitMessages = async (targets: Target[]) => {
    setSending(true);
    const enabledMessages = data.messages.filter((m) => {
      const id = getQdMessageId(m);
      return !messages[id] || messages[id].enabled;
    });
    const results: Record<string, SubmitMessageResult> = {};
    for (const target of targets) {
      switch (target.type) {
        case TargetType.WebhookProxy:
        case TargetType.Webhook: {
          const { webhook } = target;
          // If a message created a forum thread, assume subsequent
          // messages with no thread_id or thread_name set are intended
          // to send into the new thread. This should be a reasonably
          // harmless assumption since the request will fail otherwise.
          let forumThreadId: string | undefined;

          for (const message of enabledMessages) {
            const id = getQdMessageId(message);
            if (
              message.reference &&
              message.data.webhook_id &&
              webhook.id !== message.data.webhook_id
            ) {
              const result: SubmitMessageResult = {
                status: "error",
                data: {
                  code: 0,
                  message: t("skippedEdit"),
                },
              };
              results[id] = result;
              updateMessages({
                [id]: {
                  result,
                  enabled: true,
                },
              });
              continue;
            }

            let result: SubmitMessageResult | undefined;
            // TODO: ignores action rows/buttons nested in other components. need a catch all solution for these cases
            const rowsWithoutFlows: APIMessageTopLevelComponent[] = [];
            for (const row of message.data.components ?? []) {
              if (!isActionRow(row)) {
                rowsWithoutFlows.push(row);
                continue;
              }
              rowsWithoutFlows.push({
                id: row.id,
                type: row.type,
                components: [],
              });
              let ci = -1;
              for (const component of row.components) {
                ci += 1;
                // Make sure everything is saved before sending the message
                const editingProps = getSetEditingComponentProps({
                  component,
                  row,
                  componentIndex: ci,
                  data,
                  setData,
                  setEditingComponent: () => {},
                });
                let updated: APIComponentInMessageActionRow;
                try {
                  updated = await editingProps.submit(component, setError);
                } catch (e) {
                  result = {
                    status: "error",
                    data: {
                      code: 0,
                      message: `Invalid Component: ${e}`,
                    },
                  };
                  break;
                }
                const { _key: _, ...withoutFlow } = structuredClone(updated);
                (
                  rowsWithoutFlows[rowsWithoutFlows.length - 1] as typeof row
                ).components.push(withoutFlow);

                if ("flow" in withoutFlow && withoutFlow.flow) {
                  withoutFlow.flow = undefined;
                }
                if ("flows" in withoutFlow && withoutFlow.flows) {
                  withoutFlow.flows = undefined;
                }
                if (
                  withoutFlow.type === ComponentType.Button &&
                  isLinkButton(withoutFlow) &&
                  withoutFlow.custom_id
                ) {
                  // Since this is a clone that we're submitting straight to
                  // discord (not saving anywhere), we don't need to validate
                  // the URL
                  withoutFlow.custom_id = undefined;
                }
              }
            }

            const msgWithoutFlows = {
              ...message,
              data: {
                ...message.data,
                components: rowsWithoutFlows,
              },
            };
            if (!result || result.status === "success") {
              result = await submitMessage(
                target,
                msgWithoutFlows,
                files?.[id],
                undefined,
                forumThreadId,
              );
            }
            if (
              result.status === "error" &&
              result.data.code === RESTJSONErrorCodes.UnknownMessage &&
              !forumThreadId &&
              !message.thread_id &&
              message.reference
            ) {
              // Assume that the message link contains a thread ID: set it and try again
              const match = message.reference.match(MESSAGE_REF_RE);
              if (match?.[2] && match[2] !== webhook.channel_id) {
                console.log(
                  `Message ID ${match[3]} not found in webhook channel, trying again with ${match[2]} as thread ID`,
                );
                message.thread_id = match[2];
                result = await submitMessage(
                  target,
                  msgWithoutFlows,
                  files?.[id],
                );
                if (result.status === "error") {
                  // Unmutate the state since our guess was wrong
                  message.thread_id = undefined;
                }
              }
            }

            if (result.status === "success") {
              if (message.data.thread_name) {
                forumThreadId = result.data.channel_id;
              }

              // This endpoint is for keeping track of message activity &
              // un-drafting components. Therefore we don't call it unless the
              // server can make an unproxied request with the true webhook
              // token. If we allowed an alternate host to report message
              // content, we can't really verify that information.
              // Furthermore, usually proxies are for webhooks owned by
              // different applications.
              if (
                target.type === TargetType.Webhook ||
                (target.type === TargetType.WebhookProxy &&
                  !target.config.tokens_proprietary)
              ) {
                auditLogFetcher.submit(
                  {
                    type: message.reference ? "edit" : "send",
                    threadId:
                      result.data.position !== undefined
                        ? result.data.channel_id
                        : undefined,
                  },
                  {
                    method: "POST",
                    action: apiUrl(
                      BRoutes.messageLog(
                        webhook.id,
                        // We needed the token in order to arrive at a success state
                        // biome-ignore lint/style/noNonNullAssertion: ^
                        webhook.token!,
                        result.data.id,
                      ),
                    ),
                  },
                );
              }
            }

            updateMessages({
              [id]: { result, enabled: true },
            });
            results[id] = result;
          }
          break;
        }
        case TargetType.Bot: {
          console.error("Bot target is not implemented");
          break;
        }
        case TargetType.FluxerWebhook: {
          for (const message of enabledMessages) {
            const id = getQdMessageId(message);

            const result = await submitMessage(target, message, files?.[id]);
            updateMessages({
              [id]: { result, enabled: true },
            });
            results[id] = result;
          }
          break;
        }
        default:
          break;
      }
    }

    setData({
      ...data,
      messages: data.messages.map((message) => {
        if (message._id) {
          const result = results[message._id];
          if (result?.status === "success") {
            return {
              ...message,
              reference: result.reference,
            };
          }
        }
        return message;
      }),
    });

    setSending(false);
  };

  return {
    sending,
    setSending,
    messages,
    updateMessages,
    showingResult,
    setShowingResult,
    resultModal,
    submitMessages,
  };
};

type SubmissionManager = ReturnType<typeof useMessageSubmissionManager>;

export type TargetKey = `${TargetType}:${string}`;

export type DraftTargetWebhook = {
  type: TargetType.Webhook;
  webhook: APIWebhook;
};
export type DraftTargetWebhookProxy = {
  type: TargetType.WebhookProxy;
  origin: string;
  config: DiscordWebhookProxySchema;
  webhook: APIWebhook;
};
export type DraftTargetBot = TargetBot & { token: string };
export type DraftTargetFluxerWebhook = TargetFluxerWebhook & {
  webhook: FluxerAPIWebhookWithoutUser;
};
export type Target =
  | DraftTargetWebhook
  | DraftTargetWebhookProxy
  | DraftTargetBot
  | DraftTargetFluxerWebhook;

export type TargetMap = Record<TargetKey, Target>;

export const getTargetKey = (target: Target): TargetKey =>
  `${target.type}:${
    target.type === TargetType.Webhook ||
    target.type === TargetType.FluxerWebhook
      ? target.webhook.id
      : target.type === TargetType.WebhookProxy
        ? `${target.webhook.id}-${target.origin}`
        : target.type === TargetType.Bot
          ? `${target.application_id}-${target.channel_id}`
          : ""
  }`;

export const draftTargetToQueryTarget = (target: Target): QueryDataTarget => {
  switch (target.type) {
    case TargetType.Webhook:
      return {
        type: target.type,
        url: `https://discord.com/api/webhooks/${target.webhook.id}/${target.webhook.token}`,
      };
    case TargetType.WebhookProxy:
      return {
        type: target.type,
        origin: target.origin,
        id: target.webhook.id,
        token: target.webhook.token ?? "",
      };
    case TargetType.Bot: {
      const { token: _, ...rest } = target;
      return rest;
    }
    case TargetType.FluxerWebhook:
      return {
        type: target.type,
        id: target.webhook.id,
        token: target.webhook.token,
      };
    default:
      break;
  }
  throw Error("Unknown draft target type; cannot convert to query data target");
};

interface ButtonIssues {
  missingUrls?: APIButtonComponentWithURL[];
  defaultUrls?: APIButtonComponentWithURL[];
  removeSupportButton?: () => void;
  removeBotButton?: () => void;
}

const findButtonIssues = (
  message: QueryData["messages"][0]["data"],
): ButtonIssues => {
  if (!message.components) return {};

  const missingUrls: APIButtonComponentWithURL[] = [];
  const defaultUrls: APIButtonComponentWithURL[] = [];
  let removeSupportButton: (() => void) | undefined;
  let removeBotButton: (() => void) | undefined;

  const categorizeButton = (
    button: APIComponentInMessageActionRow,
    removeCallback: () => void,
  ) => {
    if (
      button.type !== ComponentType.Button ||
      button.style !== ButtonStyle.Link
    ) {
      return;
    }
    if (
      // Not sure how strict I want to be with this
      // button.label === "Support Server" &&
      button.url === "https://discohook.app/discord"
    ) {
      removeSupportButton = removeCallback;
    } else if (
      // button.label === "Invite Bot" &&
      button.url === "https://discohook.app/bot"
    ) {
      removeBotButton = removeCallback;
    } else if (button.url === "https://discohook.app") {
      defaultUrls.push(button);
    } else if (!button.url) {
      missingUrls.push(button);
    }
  };

  // This is so confusing lol. I should do something simpler
  let firstI = -1;
  const messageComponents = message.components;
  for (const firstLevel of messageComponents) {
    firstI += 1;

    if (firstLevel.type === ComponentType.Container) {
      const firstRemoveIfEmpty = () => {
        if (firstLevel.components.length === 0) {
          messageComponents.splice(firstI, 1);
        }
      };

      let secondI = -1;
      for (const secondLevel of firstLevel.components) {
        secondI += 1;
        if (secondLevel.type === ComponentType.ActionRow) {
          const secondRemoveIfEmpty = () => {
            if (secondLevel.components.length === 0) {
              firstLevel.components.splice(secondI, 1);
              firstRemoveIfEmpty();
            }
          };

          for (const child of secondLevel.components) {
            categorizeButton(child, () => {
              secondLevel.components = secondLevel.components.filter(
                (c) => c !== child,
              );
              secondRemoveIfEmpty();
            });
          }
        }
      }
    } else if (firstLevel.type === ComponentType.ActionRow) {
      const firstRemoveIfEmpty = () => {
        if (firstLevel.components.length === 0) {
          messageComponents.splice(firstI, 1);
        }
      };

      for (const child of firstLevel.components) {
        categorizeButton(child, () => {
          firstLevel.components = firstLevel.components.filter(
            (c) => c !== child,
          );
          firstRemoveIfEmpty();
        });
      }
    }
  }

  return { missingUrls, defaultUrls, removeSupportButton, removeBotButton };
};

export const MessageSendModal = (
  props: ModalProps & {
    targets: TargetMap;
    setAddingTarget: (open: boolean) => void;
    data: QueryData;
    setData: SetQueryData;
    cache?: CacheManager;
    sending: boolean;
    messages: SubmissionManager["messages"];
    updateMessages: SubmissionManager["updateMessages"];
    setShowingResult: SubmissionManager["setShowingResult"];
    submitMessages: SubmissionManager["submitMessages"];
    resultModal?: JSX.Element;
  },
) => {
  const { t } = useTranslation();
  const {
    targets,
    setAddingTarget,
    sending,
    messages,
    updateMessages,
    setShowingResult,
    submitMessages,
    resultModal,
    data,
    setData,
    cache,
  } = props;

  const [selectedTargets, setSelectedTargets] = useState<
    Record<string, boolean>
  >({});

  // We don't want to execute this hook every time selectedWebhooks updates
  // (which is also every time this hook runs)
  // biome-ignore lint/correctness/useExhaustiveDependencies: ^
  useEffect(() => {
    setSelectedTargets(
      Object.keys(targets).reduce(
        (o, targetKey) => ({
          // biome-ignore lint/performance/noAccumulatingSpread: I think this is fine
          ...o,
          // Set new targets to be enabled by default,
          // but don't affect manually updated ones
          [targetKey]: Object.keys(selectedTargets).includes(targetKey)
            ? selectedTargets[targetKey]
            : true,
        }),
        {},
      ),
    );
  }, [targets]);

  const enabledMessagesCount = Object.values(data.messages).filter((m) => {
    const id = getQdMessageId(m);
    return !messages[id] || messages[id].enabled;
  }).length;
  const withReferenceCount = Object.values(data.messages).filter((m) => {
    const id = getQdMessageId(m);
    return (
      (!messages[id] || messages[id].enabled) &&
      !!data.messages.find((m) => m._id === id)?.reference
    );
  }).length;

  const setOpen = (s: boolean) => {
    props.setOpen(s);
    if (!s) {
      updateMessages(
        Object.fromEntries(
          Object.entries(messages).map(
            // Reset result when modal is closed
            ([id, cur]) => [id, { result: undefined, enabled: cur.enabled }],
            {},
          ),
        ),
      );
    }
  };

  return (
    <Modal
      title={t("sendMessageN", { count: data.messages.length })}
      {...props}
      setOpen={setOpen}
      size="lg"
    >
      {resultModal ?? null}
      <p className="text-sm font-medium">{t("messages")}</p>
      <div className="space-y-1">
        {data.messages.length > 0 ? (
          data.messages.map((message, i) => {
            const id = getQdMessageId(message);
            let buttonIssues: ButtonIssues = {};
            try {
              buttonIssues = findButtonIssues(message.data);
            } catch {}
            return (
              <div key={`message-send-${id}`} className="">
                <div className="flex">
                  {messages[id]?.result && (
                    <button
                      type="button"
                      className={twJoin(
                        "flex me-1 px-3 rounded-lg transition border border-transparent",
                        messages[id].result.status === "error"
                          ? "bg-rose-400/20 hover:bg-rose-400/30 text-rose-500 dark:text-rose-400 hover:dark:text-rose-100 dark:border-[#362D30]"
                          : "bg-blurple/20 hover:bg-blurple/30 text-blurple dark:text-blurple-400 hover:dark:text-blurple-100 dark:border-[#222]",
                      )}
                      onClick={() => setShowingResult(messages[id].result)}
                    >
                      <CoolIcon
                        icon={
                          messages[id].result.status === "error"
                            ? "Octagon_Warning"
                            : "Info"
                        }
                        className="m-auto text-3xl"
                      />
                    </button>
                  )}
                  <div
                    className={twJoin(
                      "rounded-lg bg-gray-100 dark:bg-[#292A2E] border border-transparent dark:border-[#1E1F22]",
                      "grow w-full overflow-hidden",
                    )}
                  >
                    <label className="cursor-pointer px-3 py-2 flex grow w-full overflow-hidden">
                      <div className="my-auto grow text-left me-2 truncate">
                        <p className="font-semibold text-base truncate">
                          {getMessageDisplayName(t, i, message)}
                        </p>
                        {messages[id]?.result?.status === "error" && (
                          <p className="text-rose-400 text-sm leading-none">
                            {(() => {
                              const { result } = messages[id];
                              switch (result.data.code) {
                                case RESTJSONErrorCodes.UnknownMessage:
                                  return "Message link does not match webhook. Did you forget to provide a thread ID?";
                                case RESTJSONErrorCodes.UnknownChannel:
                                  return "Unknown thread ID. The webhook should be in the thread's parent channel.";
                                case RESTJSONErrorCodes.InvalidFormBodyOrContentType:
                                  return "Invalid data. Click the error icon for more info.";
                                default:
                                  return result.data.message;
                              }
                            })()}
                          </p>
                        )}
                      </div>
                      <input
                        type="checkbox"
                        name="message"
                        checked={!messages[id] ? true : messages[id].enabled}
                        onChange={(e) =>
                          updateMessages({
                            [id]: {
                              ...messages[id],
                              enabled: e.currentTarget.checked,
                            },
                          })
                        }
                        hidden
                      />
                      <div className="ms-auto my-auto space-x-2 rtl:space-x-reverse text-2xl text-blurple dark:text-blurple-400">
                        {message.reference && (
                          <CoolIcon
                            title={t("willBeEdited")}
                            icon="Edit_Pencil_01"
                          />
                        )}
                        <CoolIcon
                          icon={
                            !messages[id] || messages[id].enabled
                              ? "Checkbox_Check"
                              : "Checkbox_Unchecked"
                          }
                        />
                      </div>
                    </label>
                    {!!buttonIssues.removeBotButton ||
                    !!buttonIssues.removeSupportButton ? (
                      <div
                        className={twJoin(
                          "py-2 px-3 w-full",
                          "border-t border-border-normal dark:border-border-normal-dark",
                        )}
                      >
                        <div>
                          <p className="text-sm font-medium">
                            <Twemoji emoji="🔧" className="align-sub" />{" "}
                            <Trans
                              t={t}
                              i18nKey="defaultButtonsWarning"
                              components={{
                                bold: <span className="font-semibold" />,
                              }}
                            />
                          </p>
                          {!!buttonIssues.removeBotButton &&
                          !!buttonIssues.removeSupportButton ? (
                            <div className="mt-1">
                              <Button
                                discordstyle={ButtonStyle.Success}
                                className="text-sm"
                                onClick={() => {
                                  buttonIssues.removeSupportButton?.();
                                  buttonIssues.removeBotButton?.();
                                  setData({ ...data });
                                }}
                              >
                                {t("defaultButtonsRemoveAll")}
                              </Button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap mt-1 gap-2">
                              <Button
                                discordstyle={ButtonStyle.Success}
                                className={twJoin(
                                  buttonIssues.removeSupportButton
                                    ? ""
                                    : "hidden",
                                  "text-sm",
                                )}
                                onClick={() => {
                                  buttonIssues.removeSupportButton?.();
                                  setData({ ...data });
                                }}
                              >
                                {t("defaultButtonsRemoveSupport")}
                              </Button>
                              <Button
                                discordstyle={ButtonStyle.Success}
                                className={twJoin(
                                  buttonIssues.removeBotButton ? "" : "hidden",
                                  "text-sm",
                                )}
                                onClick={() => {
                                  buttonIssues.removeBotButton?.();
                                  setData({ ...data });
                                }}
                              >
                                {t("defaultButtonsRemoveBot")}
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })
        ) : (
          <p>{t("sendNoMessages")}</p>
        )}
      </div>
      <hr className="border border-gray-400 dark:border-gray-600 my-4" />
      <p className="text-sm font-medium">{t("webhooks")}</p>
      <div className="space-y-1">
        {Object.keys(targets).length > 0 ? (
          Object.entries(targets).map(([targetKey, target]) => (
            <label key={`target-${targetKey}`} className="cursor-pointer">
              <input
                type="checkbox"
                name="webhook"
                checked={!!selectedTargets[targetKey]}
                onChange={(e) =>
                  setSelectedTargets({
                    ...selectedTargets,
                    [targetKey]: e.currentTarget.checked,
                  })
                }
                hidden
              />
              <ListTarget
                t={t}
                target={target}
                channel={
                  target.type === TargetType.Webhook &&
                  target.webhook.channel_id
                    ? cache?.channel.get(target.webhook.channel_id)
                    : undefined
                }
                endComponent={
                  <CoolIcon
                    icon={
                      selectedTargets[targetKey]
                        ? "Checkbox_Check"
                        : "Checkbox_Unchecked"
                    }
                    className="text-2xl text-blurple dark:text-blurple-400"
                  />
                }
              />
            </label>
          ))
        ) : (
          <div>
            <p>{t("sendNoWebhooks")}</p>
            <Button onClick={() => setAddingTarget(true)}>
              {t("addTarget.1")}
            </Button>
          </div>
        )}
      </div>
      <ModalFooter className="flex gap-2 flex-wrap">
        <Dialog.Root>
          <Dialog.Trigger className="contents">
            <Button discordstyle={ButtonStyle.Secondary}>
              {t("havingTrouble")}
            </Button>
          </Dialog.Trigger>
          <DialogPortal>
            <DialogHeader>{t("havingTrouble")}</DialogHeader>
            <Dialog.Description>{t("troubleshootMessage")}</Dialog.Description>
          </DialogPortal>
        </Dialog.Root>
        <Button
          disabled={
            countSelected(selectedTargets) === 0 ||
            enabledMessagesCount === 0 ||
            sending
          }
          loading={sending}
          onClick={() =>
            submitMessages(
              Object.entries(targets)
                .filter(([targetKey]) => selectedTargets[targetKey])
                .map(([, target]) => target),
            )
          }
        >
          {t(
            countSelected(selectedTargets) <= 1 && enabledMessagesCount > 1
              ? withReferenceCount === 0
                ? "sendAll"
                : "submitAll"
              : countSelected(selectedTargets) > 1
                ? withReferenceCount === 0
                  ? "sendToAll"
                  : "submitToAll"
                : withReferenceCount === 0
                  ? "send"
                  : withReferenceCount === enabledMessagesCount
                    ? "edit"
                    : "submit",
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
};
