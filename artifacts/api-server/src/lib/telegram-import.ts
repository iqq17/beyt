import { createHash } from "node:crypto";
import { extname } from "node:path";
import { and, eq } from "drizzle-orm";
import { db, rentalListingsTable, usersTable } from "@workspace/db";
import { parseTelegramListingCaption } from "./telegram-caption";
import { getAuthorizedTelegramUserIds, isAuthorizedTelegramUser } from "./telegram-auth";
import { getListingMediaStorage } from "./objectStorage";
import {
  channelMatches,
  listingGroupKey,
  mediaItemsFor,
  resolveTelegramSource,
  shouldApplyCaption,
  type SourceMessage,
  type TelegramFile,
  type TelegramMessage,
} from "./telegram-forward";

const CHANNEL_USERNAME = "MHCoApartmentsEgypt";
const MAX_CLOUD_BOT_DOWNLOAD = 20 * 1024 * 1024;
const storage = getListingMediaStorage();
const importLocks = new Map<string, Promise<void>>();

export type TelegramUpdate = {
  update_id: number;
  message?: TelegramMessage;
  channel_post?: TelegramMessage;
};

type TelegramApiEnvelope<T> = { ok?: boolean; result?: T };
export class TelegramMediaTooLargeError extends Error {
  constructor() {
    super("Telegram's cloud Bot API cannot download media over 20 MB.");
    this.name = "TelegramMediaTooLargeError";
  }
}

class UnsupportedTelegramMediaError extends Error {
  constructor() {
    super("This Telegram media format is not supported.");
    this.name = "UnsupportedTelegramMediaError";
  }
}

function getBotToken(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) throw new Error("Telegram bot token is not configured.");
  return token;
}

export function getTelegramWebhookSecret(): string {
  return createHash("sha256").update(`beyt-telegram-webhook:${getBotToken()}`).digest("hex");
}

async function callTelegramApi<T>(method: string, payload: Record<string, unknown> = {}): Promise<T> {
  const token = getBotToken();
  let response: Response;
  try {
    response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new Error("Telegram could not be reached.");
  }

  let envelope: TelegramApiEnvelope<T> | null = null;
  try {
    envelope = await response.json() as TelegramApiEnvelope<T>;
  } catch {
    // Treat invalid responses as a safe, generic API failure.
  }
  if (!response.ok || envelope?.ok !== true || envelope.result === undefined) {
    throw new Error("Telegram rejected the bot request.");
  }
  return envelope.result;
}

export async function configureTelegramWebhook(webhookUrl: string): Promise<{ username: string }> {
  const bot = await callTelegramApi<{ username?: string }>("getMe");
  await callTelegramApi<boolean>("setWebhook", {
    url: webhookUrl,
    secret_token: getTelegramWebhookSecret(),
    allowed_updates: ["message", "channel_post"],
    max_connections: 1,
    drop_pending_updates: false,
  });
  return { username: bot.username || "your bot" };
}

export type TelegramWebhookInfo = {
  url: string;
  pendingUpdates: number;
  lastError?: string;
  lastErrorAt?: string;
};

export async function getTelegramWebhookInfo(): Promise<{ username: string; info: TelegramWebhookInfo }> {
  const bot = await callTelegramApi<{ username?: string }>("getMe");
  const info = await callTelegramApi<{
    url?: string; pending_update_count?: number; last_error_message?: string; last_error_date?: number;
  }>("getWebhookInfo");
  return {
    username: bot.username || "your bot",
    info: {
      url: info.url || "",
      pendingUpdates: info.pending_update_count ?? 0,
      lastError: info.last_error_message || undefined,
      lastErrorAt: info.last_error_date ? new Date(info.last_error_date * 1000).toISOString() : undefined,
    },
  };
}

async function sendTelegramMessage(chatId: number, text: string): Promise<void> {
  try {
    await callTelegramApi("sendMessage", { chat_id: chatId, text });
  } catch {
    // A failed reply must not discard an already imported listing.
  }
}

function makeListingId(key: string): string {
  return `tg_${createHash("sha256").update(key).digest("hex").slice(0, 36)}`;
}

function withImportLock<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = importLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  importLocks.set(key, current);
  return previous.then(work).finally(() => {
    release();
    if (importLocks.get(key) === current) importLocks.delete(key);
  });
}

function mimeTypeFor(file: TelegramFile, filePath: string, defaultType: string): string {
  if (file.mime_type) return file.mime_type;
  const extension = extname(filePath).toLowerCase();
  if (extension === ".webm") return "video/webm";
  if (extension === ".mov") return "video/quicktime";
  if (extension === ".png") return "image/png";
  if (extension === ".webp") return "image/webp";
  return defaultType;
}

async function downloadAndStore(file: TelegramFile, ownerId: string, defaultType: string): Promise<string> {
  if (file.file_size && file.file_size > MAX_CLOUD_BOT_DOWNLOAD) throw new TelegramMediaTooLargeError();
  const fileInfo = await callTelegramApi<{ file_path?: string; file_size?: number }>("getFile", { file_id: file.file_id });
  if (!fileInfo.file_path) throw new Error("Telegram did not return a media file path.");
  if (fileInfo.file_size && fileInfo.file_size > MAX_CLOUD_BOT_DOWNLOAD) throw new TelegramMediaTooLargeError();

  let response: Response;
  try {
    response = await fetch(`https://api.telegram.org/file/bot${getBotToken()}/${fileInfo.file_path}`, {
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new Error("Telegram media could not be downloaded.");
  }
  if (!response.ok) throw new Error("Telegram media could not be downloaded.");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_CLOUD_BOT_DOWNLOAD) throw new TelegramMediaTooLargeError();
  if (!bytes.length) throw new Error("Telegram returned an empty media file.");

  const contentType = mimeTypeFor(file, fileInfo.file_path, defaultType);
  const supported = new Set(["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm", "video/quicktime"]);
  if (!supported.has(contentType)) throw new UnsupportedTelegramMediaError();
  const isVideo = contentType.startsWith("video/");
  if (bytes.length > (isVideo ? 50 : 15) * 1024 * 1024) throw new UnsupportedTelegramMediaError();

  const { uploadURL, objectPath } = await storage.createUpload();
  let uploadResponse: Response;
  try {
    uploadResponse = await fetch(uploadURL, {
      method: "PUT",
      headers: { "Content-Type": contentType },
      body: bytes,
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new Error("Listing media could not be saved to storage.");
  }
  if (!uploadResponse.ok) throw new Error("Listing media could not be saved to storage.");
  await storage.assignPrivateOwner(objectPath, ownerId);
  return objectPath;
}

async function getBrokerOwnerId(): Promise<string> {
  const email = process.env.BROKER_ADMIN_EMAIL?.trim().toLowerCase();
  if (!email) throw new Error("Broker access is not configured.");
  const [owner] = await db.select({ id: usersTable.id }).from(usersTable)
    .where(eq(usersTable.email, email))
    .limit(1);
  if (!owner) throw new Error("Sign in to the broker dashboard before importing channel posts.");
  return owner.id;
}

async function importMessage(message: TelegramMessage, source: SourceMessage, ownerId: string): Promise<{
  listingId: string;
  duplicate: boolean;
  created: boolean;
  mediaWarning?: string;
}> {
  const listingId = makeListingId(listingGroupKey(message, source));
  const sourceUrl = source.sourceUrl;

  return withImportLock(listingId, async () => {
    const [existing] = await db.select().from(rentalListingsTable)
      .where(eq(rentalListingsTable.id, listingId))
      .limit(1);
    const current = (existing?.listing ?? null) as Record<string, unknown> | null;
    const seenMessageIds = Array.isArray(current?.telegramSourceMessageIds)
      ? current.telegramSourceMessageIds.filter((id): id is number => typeof id === "number")
      : [];
    if (seenMessageIds.includes(source.messageId)) {
      return { listingId, duplicate: true, created: false };
    }

    const seenMediaIds = Array.isArray(current?.telegramMediaUniqueIds)
      ? current.telegramMediaUniqueIds.filter((id): id is string => typeof id === "string")
      : [];
    const freshImages: string[] = [];
    let videoId: string | undefined;
    let videoCover: string | undefined;
    let mediaWarning: string | undefined;
    const files = mediaItemsFor(message);

    const newMediaIds: string[] = [];
    for (const item of files) {
      if (item.file.file_unique_id && seenMediaIds.includes(item.file.file_unique_id)) continue;
      if (item.kind === "video") {
        const thumbnail = item.file.thumbnail ?? item.file.thumb;
        if (thumbnail?.file_id && (!thumbnail.file_unique_id || !seenMediaIds.includes(thumbnail.file_unique_id))) {
          try {
            const thumbnailPath = await downloadAndStore(thumbnail, ownerId, "image/jpeg");
            videoCover = thumbnailPath;
            freshImages.push(thumbnailPath);
            if (thumbnail.file_unique_id) newMediaIds.push(thumbnail.file_unique_id);
          } catch (error) {
            if (error instanceof TelegramMediaTooLargeError || error instanceof UnsupportedTelegramMediaError) {
              mediaWarning = "Telegram could not import the video preview image.";
            } else {
              mediaWarning = "The video preview image could not be saved. The listing details were preserved.";
            }
          }
        }
      }
      try {
        const objectPath = await downloadAndStore(
          item.file,
          ownerId,
          item.kind === "video" ? "video/mp4" : "image/jpeg",
        );
        if (item.kind === "image") freshImages.push(objectPath);
        else videoId = objectPath;
        if (item.file.file_unique_id) newMediaIds.push(item.file.file_unique_id);
      } catch (error) {
        // Media problems never block the draft: keep the listing details and
        // tell the sender what to add from the dashboard.
        mediaWarning = item.kind === "video" && error instanceof TelegramMediaTooLargeError
          ? videoCover
            ? "The video is over Telegram's 20 MB download limit. Its preview image and listing details were saved; upload the full clip from the dashboard (up to 50 MB)."
            : "The video is over Telegram's 20 MB download limit. The listing details were saved; upload the full clip from the dashboard (up to 50 MB)."
          : error instanceof TelegramMediaTooLargeError || error instanceof UnsupportedTelegramMediaError
            ? error.message
            : item.kind === "video"
              ? "The video could not be saved. The listing details were preserved; add the clip from the dashboard."
              : "A photo could not be saved. The listing details were preserved; add the photo from the dashboard.";
      }
    }

    const text = message.caption ?? message.text ?? "";
    // Album captions can arrive on any message of the group, so parse the
    // caption whenever the draft has not had one applied yet.
    const applyCaption = shouldApplyCaption(current, text);
    const parsedListing: Record<string, unknown> = applyCaption
      ? {
          ...parseTelegramListingCaption(text, listingId, sourceUrl),
          ...(current ? {
            images: current.images,
            videoId: current.videoId,
            videoCover: current.videoCover,
            sourceUrl: current.sourceUrl,
          } : {}),
          telegramCaptionImported: true,
        }
      : current ?? parseTelegramListingCaption(text, listingId, sourceUrl);
    const currentImages = Array.isArray(parsedListing.images)
      ? parsedListing.images.filter((path): path is string => typeof path === "string")
      : [];
    const listing: Record<string, unknown> = {
      ...parsedListing,
      images: [...new Set([...currentImages, ...freshImages])].slice(0, 12),
      videoId: parsedListing.videoId ?? videoId,
      videoCover: parsedListing.videoCover ?? videoCover,
      sourceUrl: parsedListing.sourceUrl ?? sourceUrl,
      telegramSourceMessageIds: [...seenMessageIds, source.messageId],
      telegramMediaUniqueIds: [...new Set([...seenMediaIds, ...newMediaIds])],
    };

    if (existing) {
      await db.update(rentalListingsTable).set({ listing, updatedAt: new Date() })
        .where(and(eq(rentalListingsTable.id, listingId), eq(rentalListingsTable.ownerId, ownerId)));
    } else {
      await db.insert(rentalListingsTable).values({
        id: listingId,
        ownerId,
        listing,
        status: "draft",
      });
    }

    return { listingId, duplicate: false, created: !existing, mediaWarning };
  });
}

export async function handleTelegramUpdate(update: TelegramUpdate): Promise<void> {
  const message = update.channel_post ?? update.message;
  if (!message) return;
  const authorizedUserIds = getAuthorizedTelegramUserIds();

  if (message.chat.type === "private" && message.text?.trim().startsWith("/start")) {
    const senderId = message.from?.id;
    if (authorizedUserIds.size === 0) {
      await sendTelegramMessage(
        message.chat.id,
        senderId
          ? `Your Telegram ID is ${senderId}. Share it with Beyt's operator to request listing access.`
          : "Add TELEGRAM_ADMIN_USER_ID in Replit Secrets before using this bot.",
      );
      return;
    }
    if (!isAuthorizedTelegramUser(senderId, authorizedUserIds)) {
      await sendTelegramMessage(
        message.chat.id,
        senderId
          ? `This Telegram account is not authorised to import Beyt listings. Your Telegram ID is ${senderId}; share it with Beyt's operator to request access.`
          : "This Telegram account is not authorised to import Beyt listings.",
      );
      return;
    }
    await sendTelegramMessage(
      message.chat.id,
      `Send a listing message here, or forward a post from @${CHANNEL_USERNAME}. Listing details are saved as an unpublished draft even if a video is over Telegram's 20 MB download limit. You can upload the full clip from the Beyt dashboard (up to 50 MB). Review and edit every draft before publishing.`,
    );
    return;
  }

  const resolved = resolveTelegramSource(message, Boolean(update.channel_post));
  const source = resolved.source;
  if (update.channel_post) {
    // Only the configured listings channel imports automatically.
    if (!channelMatches(source.chat, CHANNEL_USERNAME)) return;
  } else if (message.chat.type === "private") {
    if (!isAuthorizedTelegramUser(message.from?.id, authorizedUserIds)) {
      const senderId = message.from?.id;
      await sendTelegramMessage(
        message.chat.id,
        senderId
          ? `This Telegram account is not authorised to import Beyt listings. Your Telegram ID is ${senderId}; share it with Beyt's operator to request access.`
          : "This Telegram account is not authorised to import Beyt listings. Send /start for setup instructions.",
      );
      return;
    }
    // Authorised operators may send a new listing, or forward a post from any
    // channel (including @MHCoApartmentsEgypt). Every import stays a draft.
  } else {
    return;
  }

  if (update.channel_post) {
    const ownerId = await getBrokerOwnerId();
    await importMessage(message, source, ownerId);
    return;
  }

  // Private imports reply to the sender instead of failing the webhook, so a
  // configuration problem does not make Telegram retry the update forever.
  let result: Awaited<ReturnType<typeof importMessage>>;
  try {
    const ownerId = await getBrokerOwnerId();
    result = await importMessage(message, source, ownerId);
  } catch (error) {
    const reason = error instanceof Error && /broker|sign in/i.test(error.message)
      ? error.message
      : "Something went wrong while saving it.";
    await sendTelegramMessage(message.chat.id, `That listing could not be saved. ${reason} Please try again in a moment.`);
    return;
  }

  // For albums, reply once (on the message that created the draft or carried
  // the caption) rather than once per photo.
  const isAlbumFollowUp = Boolean(message.media_group_id) && !result.created && !(message.caption ?? "").trim();
  if (isAlbumFollowUp) return;
  const response = result.duplicate
    ? "That Telegram post is already in the dashboard."
    : result.mediaWarning
      ? `Draft saved. ${result.mediaWarning} Open the dashboard to review the text and add smaller media if needed.`
      : "Draft saved. Open the Beyt dashboard to review and edit it before publishing.";
  await sendTelegramMessage(message.chat.id, response);
}
