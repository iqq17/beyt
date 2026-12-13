// Pure helpers for working out where a Telegram listing came from and how to
// merge album messages. Kept free of database and network imports so they can
// be unit tested.

export type TelegramChat = {
  id: number;
  type?: string;
  username?: string;
  title?: string;
};

export type TelegramFile = {
  file_id: string;
  file_unique_id?: string;
  file_size?: number;
  mime_type?: string;
  file_name?: string;
  thumbnail?: TelegramFile;
  thumb?: TelegramFile;
};

export type TelegramMessage = {
  message_id: number;
  chat: TelegramChat;
  date?: number;
  text?: string;
  caption?: string;
  media_group_id?: string;
  from?: { id?: number };
  forward_origin?: { type?: string; chat?: TelegramChat; message_id?: number };
  forward_from_chat?: TelegramChat;
  forward_from_message_id?: number;
  photo?: TelegramFile[];
  video?: TelegramFile;
  document?: TelegramFile;
};

export type SourceMessage = {
  chat: TelegramChat;
  messageId: number;
  sourceUrl?: string;
};

export type ResolvedSource =
  | { kind: "channel-post"; source: SourceMessage }
  | { kind: "forwarded-channel-post"; source: SourceMessage }
  | { kind: "direct"; source: SourceMessage };

function publicPostUrl(chat: TelegramChat, messageId: number): string | undefined {
  const username = chat.username?.trim();
  return username ? `https://t.me/${username}/${messageId}` : undefined;
}

export function channelMatches(chat: TelegramChat, channelUsername: string): boolean {
  return Boolean(chat.username) && chat.username!.toLowerCase() === channelUsername.toLowerCase();
}

/**
 * Works out the original post behind a message.
 *
 * - A channel post is its own source.
 * - A message forwarded from a channel points back at the channel post, using
 *   the Bot API 7+ `forward_origin` field or the legacy `forward_from_*` fields.
 * - Anything else (typed by the operator, or forwarded from a person or group)
 *   is treated as a new listing whose source is the private message itself.
 */
export function resolveTelegramSource(message: TelegramMessage, isChannelPost: boolean): ResolvedSource {
  if (isChannelPost) {
    return {
      kind: "channel-post",
      source: { chat: message.chat, messageId: message.message_id, sourceUrl: publicPostUrl(message.chat, message.message_id) },
    };
  }
  const origin = message.forward_origin;
  if (origin?.type === "channel" && origin.chat && Number.isInteger(origin.message_id)) {
    const messageId = origin.message_id as number;
    return {
      kind: "forwarded-channel-post",
      source: { chat: origin.chat, messageId, sourceUrl: publicPostUrl(origin.chat, messageId) },
    };
  }
  if (message.forward_from_chat && Number.isInteger(message.forward_from_message_id)) {
    const messageId = message.forward_from_message_id as number;
    return {
      kind: "forwarded-channel-post",
      source: { chat: message.forward_from_chat, messageId, sourceUrl: publicPostUrl(message.forward_from_chat, messageId) },
    };
  }
  return { kind: "direct", source: { chat: message.chat, messageId: message.message_id } };
}

/**
 * The key that groups every message of one listing. Albums share a
 * media_group_id; a single post is keyed by its source message.
 */
export function listingGroupKey(message: TelegramMessage, source: SourceMessage): string {
  return message.media_group_id
    ? `group:${source.chat.id}:${message.media_group_id}`
    : `message:${source.chat.id}:${source.messageId}`;
}

export type TelegramMediaItem = { file: TelegramFile; kind: "image" | "video" };

/** Photos, videos, and photo/video files sent as documents. */
export function mediaItemsFor(message: TelegramMessage): TelegramMediaItem[] {
  const items: TelegramMediaItem[] = [];
  const photo = message.photo?.length
    ? [...message.photo].sort((left, right) => (right.file_size ?? 0) - (left.file_size ?? 0))[0]
    : undefined;
  if (photo) items.push({ file: photo, kind: "image" });
  if (message.video) items.push({ file: message.video, kind: "video" });
  const document = message.document;
  if (document) {
    const type = document.mime_type ?? "";
    const name = document.file_name?.toLowerCase() ?? "";
    if (type.startsWith("image/") || /\.(jpe?g|png|webp)$/.test(name)) items.push({ file: document, kind: "image" });
    else if (type.startsWith("video/") || /\.(mp4|mov|webm)$/.test(name)) items.push({ file: document, kind: "video" });
  }
  return items;
}

/**
 * In an album only one message usually carries the caption, and Telegram does
 * not promise it arrives first. Apply a caption when the stored draft has not
 * had one yet.
 */
export function shouldApplyCaption(current: Record<string, unknown> | null, text: string): boolean {
  if (!text.trim()) return false;
  if (!current) return true;
  return current.telegramCaptionImported !== true;
}
