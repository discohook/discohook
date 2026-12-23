import { Popover } from "@base-ui/react/popover";
import {
  type APIActionRowComponent,
  type APIButtonComponent,
  type APIComponentInMessageActionRow,
  type APISelectMenuComponent,
  ButtonStyle,
  ComponentType,
} from "discord-api-types/v10";
import { useTranslation } from "react-i18next";
import { twJoin } from "tailwind-merge";
import type { TFunction } from "~/types/i18next";
import type {
  CacheManager,
  ResolvableAPIChannel,
  ResolvableAPIGuildMember,
  ResolvableAPIRole,
} from "~/util/cache/CacheManager";
import { cdn, cdnImgAttributes } from "~/util/discord";
import {
  type APIMenuActionItemComponent,
  type APIOverflowMenuComponent,
  asOverflowMenu,
  isLinkMenuItem,
  MenuActionItemStyle,
} from "~/util/overflowMenu";
import { getUserAvatar } from "~/util/users";
import { Button } from "../Button";
import { CoolIcon } from "../icons/CoolIcon";
import { RoleShield } from "../icons/role";
import { Twemoji } from "../icons/Twemoji";
import { channelIcons } from "./Markdown";
import { AuthorType } from "./Message.client";
import { PreviewOverflowMenu } from "./OverflowMenu";

type PreviewComponent<T> = React.FC<{
  data: T;
  onClick?: React.ButtonHTMLAttributes<HTMLButtonElement>["onClick"];
  authorType?: AuthorType;
  cache?: CacheManager;
  t?: TFunction;
}>;

export const PreviewButton: PreviewComponent<APIButtonComponent> = ({
  data,
  onClick,
  authorType,
}) => {
  const nonSendable = authorType
    ? authorType < AuthorType.ApplicationWebhook
    : undefined;

  const button = (
    <Button
      discordstyle={data.style}
      emoji={data.style !== ButtonStyle.Premium ? data.emoji : undefined}
      disabled={data.disabled ?? false}
      className={twJoin("!text-sm", nonSendable ? "hidden" : undefined)}
      onClick={onClick}
    >
      {data.style !== ButtonStyle.Premium ? data.label : `SKU ${data.sku_id}`}
    </Button>
  );
  return data.style === ButtonStyle.Link && data.url !== "" ? (
    <a href={data.url} target="_blank" rel="noreferrer" className="contents">
      {button}
    </a>
  ) : (
    button
  );
};

const PreviewSelectOption: React.FC<{
  label: string;
  description?: string;
  icon?: React.ReactNode;
}> = ({ label, description, icon }) => {
  return (
    <div className="flex items-center gap-2 last:rounded-b-lg hover:bg-[#F2F2F3] hover:dark:bg-[#43444B] w-full p-2 cursor-pointer">
      {icon}
      <div className="truncate text-sm font-medium">
        <p className="truncate leading-[18px]">{label}</p>
        {description && (
          <p className="truncate text-[#4e5058] dark:text-[#b5bac1] leading-[18px]">
            {description}
          </p>
        )}
      </div>
    </div>
  );
};

const PreviewMemberSelectOption: React.FC<{
  member: ResolvableAPIGuildMember;
}> = ({ member }) => (
  <PreviewSelectOption
    label={member.nick ?? member.user.global_name ?? member.user.username}
    icon={
      <img
        src={getUserAvatar({
          discordUser: {
            id: BigInt(member.user.id),
            discriminator: null,
            avatar: null,
          },
        })}
        className="size-[22px] shrink-0 rounded-full"
        alt=""
      />
    }
  />
);

const PreviewRoleSelectOption: React.FC<{
  role: ResolvableAPIRole;
}> = ({ role }) => (
  <PreviewSelectOption
    label={role.name}
    icon={
      role.icon ? (
        <img
          {...cdnImgAttributes(32, (size) =>
            // biome-ignore lint/style/noNonNullAssertion: Conditional render
            cdn.roleIcon(role.id, role.icon!, { size }),
          )}
          className="w-[22px] h-[22px] shrink-0 rounded-full object-contain"
          alt={role.name}
        />
      ) : role.unicode_emoji ? (
        <Twemoji
          emoji={role.unicode_emoji}
          className="w-[22px] h-[22px] shrink-0 align-middle"
          spanClassName="contents"
        />
      ) : (
        <RoleShield
          style={{ color: `#${role.color.toString(16)}` }}
          className="mr-2"
        />
      )
    }
  />
);

const PreviewChannelSelectOption: React.FC<{
  channel: ResolvableAPIChannel;
}> = ({ channel }) => (
  <PreviewSelectOption
    label={channel.name ?? ""}
    icon={channelIcons[channel.type]({ className: "mr-2" })}
  />
);

export const PreviewSelect: PreviewComponent<APISelectMenuComponent> = ({
  data,
  onClick,
  authorType,
  cache,
  t,
}) => {
  const shouldLeftPad =
    "options" in data && data.options.filter((o) => o.emoji).length !== 0;
  const nonSendable = authorType
    ? authorType < AuthorType.ActionableWebhook
    : undefined;

  return (
    <Popover.Root>
      <Popover.Trigger
        disabled={data.disabled}
        onClick={(e) => {
          if (onClick) {
            e.preventBaseUIHandler();
            onClick(e);
          } else if (!data.disabled) {
            // e.currentTarget.dataset.open = String(
            //   e.currentTarget.dataset.open === "false",
            // );
          }
        }}
        render={
          <button
            type="button"
            data-type={data.type}
            data-custom-id={data.custom_id}
            className={twJoin(
              "group/trigger",
              "max-w-[400px] mr-4 box-border items-center gap-x-2",
              "rounded-lg p-2 text-left bg-[#ebebeb] dark:bg-[#1e1f22] border border-black/[0.08] dark:border-transparent hover:border-[#c4c9ce] dark:hover:border-[#020202] transition-[border,_opacity] duration-200 font-medium cursor-pointer grid grid-cols-[1fr_auto] items-center w-full disabled:opacity-60 disabled:cursor-not-allowed",
              nonSendable ? "hidden" : undefined,
            )}
          />
        }
      >
        <span className="truncate text-[#5c5e66] dark:text-[#949ba4] leading-none">
          {data.placeholder ?? (t ? t("defaultPlaceholder") : "")}
        </span>
        <CoolIcon
          icon="Chevron_Down"
          className="group-data-[popup-open]/trigger:rotate-180"
        />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={4} side="bottom" className="z-[35]">
          <Popover.Popup
            className={twJoin(
              "box-border rounded-lg w-[--anchor-width] overflow-y-auto max-h-64",
              "bg-white dark:bg-[#3C3D44] border border-[#e3e5e8] dark:border-[#1e1f22]",
            )}
          >
            {data.type === ComponentType.StringSelect
              ? data.options.map((option, oi) => (
                  <PreviewSelectOption
                    key={`preview-select-option-${oi}-${option.value}`}
                    label={option.label}
                    description={option.description}
                    icon={
                      option.emoji?.id ? (
                        <img
                          src={cdn.emoji(option.emoji.id)}
                          className="w-[22px] h-[22px] shrink-0 object-contain"
                          alt={option.emoji.name}
                        />
                      ) : option.emoji?.name ? (
                        <Twemoji
                          emoji={option.emoji.name}
                          className="w-[22px] h-[22px] shrink-0 align-middle"
                          spanClassName="contents"
                        />
                      ) : shouldLeftPad ? (
                        <div className="w-[22px] shrink-0" />
                      ) : undefined
                    }
                  />
                ))
              : cache &&
                (data.type === ComponentType.UserSelect ? (
                  cache.member
                    .getAll()
                    .map((member) => (
                      <PreviewMemberSelectOption
                        key={`preview-select-${data.type}-option-${member.user.id}`}
                        member={member}
                      />
                    ))
                ) : data.type === ComponentType.RoleSelect ? (
                  cache.role
                    .getAll()
                    .map((role) => (
                      <PreviewRoleSelectOption
                        key={`preview-select-${data.type}-option-${role.id}`}
                        role={role}
                      />
                    ))
                ) : data.type === ComponentType.MentionableSelect ? (
                  <>
                    {cache.role.getAll().map((role) => (
                      <PreviewRoleSelectOption
                        key={`preview-select-${data.type}-option-${role.id}-role`}
                        role={role}
                      />
                    ))}
                    {cache.member.getAll().map((member) => (
                      <PreviewMemberSelectOption
                        key={`preview-select-${data.type}-option-${member.user.id}-user`}
                        member={member}
                      />
                    ))}
                  </>
                ) : data.type === ComponentType.ChannelSelect ? (
                  cache.channel
                    .getAll()
                    .map((channel) => (
                      <PreviewChannelSelectOption
                        key={`preview-select-${data.type}-option-${channel.id}`}
                        channel={channel}
                      />
                    ))
                ) : (
                  <></>
                ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
};

const PreviewMenuItemEmoji: React.FC<{
  emoji: NonNullable<APIMenuActionItemComponent["emoji"]>;
}> = ({ emoji }) =>
  emoji.id ? (
    <img
      src={cdn.emoji(emoji.id, emoji.animated ? "gif" : "webp")}
      className="size-[18px] shrink-0 object-contain"
      alt={emoji.name}
    />
  ) : emoji.name ? (
    <Twemoji
      emoji={emoji.name}
      className="size-[18px] shrink-0 align-middle"
      spanClassName="contents"
    />
  ) : null;

const PreviewMenuItem: React.FC<{ item: APIMenuActionItemComponent }> = ({
  item,
}) => {
  const isLink = isLinkMenuItem(item);
  const isDanger = item.style === MenuActionItemStyle.Danger;
  const content = (
    <div
      className={twJoin(
        "flex items-center gap-2 rounded px-2 py-1.5 w-full text-start",
        item.disabled
          ? "opacity-50 cursor-not-allowed"
          : isDanger
            ? "cursor-pointer text-[#d22d39] dark:text-[#f57976] hover:bg-[#d22d39] hover:text-white dark:hover:text-white"
            : "cursor-pointer hover:bg-[#97979f29] dark:hover:bg-[#97979f1f]",
      )}
    >
      {item.emoji ? <PreviewMenuItemEmoji emoji={item.emoji} /> : null}
      <div className="min-w-0 grow">
        <p className="truncate text-sm font-medium leading-[18px]">
          {item.label}
        </p>
        {item.description ? (
          <p
            className={twJoin(
              "truncate text-xs leading-4",
              isDanger ? "opacity-80" : "text-[#5c5e66] dark:text-[#949ba4]",
            )}
          >
            {item.description}
          </p>
        ) : null}
      </div>
      {isLink ? (
        <CoolIcon icon="External_Link" className="shrink-0 text-base" />
      ) : null}
    </div>
  );

  return isLink && item.url && !item.disabled ? (
    <a href={item.url} target="_blank" rel="noreferrer" className="contents">
      {content}
    </a>
  ) : (
    content
  );
};

export const PreviewOverflowMenu: PreviewComponent<
  APIOverflowMenuComponent
> = ({ data, onClick, authorType }) => {
  const nonSendable = authorType
    ? authorType < AuthorType.ActionableWebhook
    : undefined;
  const groups = data.groups.filter((g) => g.components.length !== 0);

  return (
    <Popover.Root>
      <Popover.Trigger
        onClick={(e) => {
          if (onClick) {
            e.preventBaseUIHandler();
            onClick(e);
          }
        }}
        render={
          // Not using <Button/> because the trigger needs a ref
          <button
            type="button"
            data-type={data.type}
            aria-label="More"
            className={twJoin(
              "flex items-center justify-center h-8 px-2.5 rounded-lg border transition shrink-0",
              // Secondary button colors, see <Button/>
              "bg-[#97979f29] hover:bg-[#97979f47] dark:bg-[#97979f1f] hover:dark:bg-[#97979f33] active:bg-[#83838b14] active:dark:bg-[#50505a4d] text-[#0c0c0e] dark:text-[#ebebed] border-[#97979f33] dark:border-[#97979f0a]",
              nonSendable ? "hidden" : undefined,
            )}
          />
        }
      >
        <CoolIcon icon="More_Horizontal" className="text-xl block" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          sideOffset={4}
          side="bottom"
          align="start"
          className="z-[35]"
        >
          <Popover.Popup
            className={twJoin(
              "box-border rounded-lg p-1.5 w-56 overflow-y-auto max-h-80",
              "bg-white dark:bg-[#28282d] border border-[#e3e5e8] dark:border-[#97979f1f] shadow-lg",
            )}
          >
            {groups.map((group, gi) => (
              <div
                key={`preview-overflow-group-${gi}`}
                className={twJoin(
                  gi === 0
                    ? undefined
                    : "mt-1 pt-1 border-t border-[#97979f33] dark:border-[#97979f1f]",
                )}
              >
                {group.label ? (
                  <p className="px-2 pt-1 pb-0.5 text-xs font-semibold uppercase text-[#5c5e66] dark:text-[#949ba4] truncate">
                    {group.label}
                  </p>
                ) : null}
                {group.components.map((item, ii) => (
                  <PreviewMenuItem
                    key={`preview-overflow-item-${gi}-${ii}`}
                    item={item}
                  />
                ))}
              </div>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
};

export const GenericPreviewComponentInActionRow: PreviewComponent<
  APIComponentInMessageActionRow
> = (props) => {
  const menu = asOverflowMenu(props.data);
  if (menu) {
    return <PreviewOverflowMenu {...props} data={menu} />;
  }
  switch (props.data.type) {
    case ComponentType.Button:
      return <PreviewButton {...props} data={props.data} />;
    case ComponentType.StringSelect:
    case ComponentType.UserSelect:
    case ComponentType.RoleSelect:
    case ComponentType.MentionableSelect:
    case ComponentType.ChannelSelect:
      return <PreviewSelect {...props} data={props.data} />;
    case ComponentType.OverflowMenu:
      return <PreviewOverflowMenu {...props} data={props.data} />;
    default:
      return <></>;
  }
};

export const PreviewActionRow: React.FC<{
  component: APIActionRowComponent<APIComponentInMessageActionRow>;
  authorType?: AuthorType;
  cache?: CacheManager;
}> = ({ component: row, authorType, cache }) => {
  const { t } = useTranslation();
  const isAllLinkButtons = !row.components
    .map(
      (c) =>
        !asOverflowMenu(c) &&
        c.type === ComponentType.Button &&
        c.style === ButtonStyle.Link,
    )
    .includes(false);

  return (
    <div className="flex flex-wrap gap-2">
      {row.components.map((component, ci) => (
        <div key={`action-row-component-${ci}`} className="contents">
          <GenericPreviewComponentInActionRow
            data={component}
            authorType={
              // We shouldn't lie about the author type
              (authorType === undefined ||
                authorType < AuthorType.ApplicationWebhook) &&
              isAllLinkButtons
                ? AuthorType.ApplicationWebhook
                : authorType
            }
            cache={cache}
            t={t}
          />
        </div>
      ))}
    </div>
  );
};
