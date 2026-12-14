import assert from "node:assert/strict";
import test from "node:test";
import {
  channelMatches,
  listingGroupKey,
  mediaItemsFor,
  resolveTelegramSource,
  shouldApplyCaption,
} from "../src/lib/telegram-forward.ts";

const privateChat = { id: 555, type: "private" };
const channel = { id: -100123, type: "channel", username: "MHCoApartmentsEgypt", title: "MH Co" };

test("a forwarded channel post (Bot API 7 forward_origin) points back at the original post", () => {
  const resolved = resolveTelegramSource({
    message_id: 9,
    chat: privateChat,
    forward_origin: { type: "channel", chat: channel, message_id: 412 },
  }, false);
  assert.equal(resolved.kind, "forwarded-channel-post");
  assert.equal(resolved.source.messageId, 412);
  assert.equal(resolved.source.sourceUrl, "https://t.me/MHCoApartmentsEgypt/412");
  assert.equal(channelMatches(resolved.source.chat, "mhcoapartmentsegypt"), true);
});

test("legacy forward_from_chat fields still resolve", () => {
  const resolved = resolveTelegramSource({
    message_id: 9,
    chat: privateChat,
    forward_from_chat: channel,
    forward_from_message_id: 77,
  }, false);
  assert.equal(resolved.kind, "forwarded-channel-post");
  assert.equal(resolved.source.sourceUrl, "https://t.me/MHCoApartmentsEgypt/77");
});

test("a post forwarded from another or private channel is accepted without a broken link", () => {
  const resolved = resolveTelegramSource({
    message_id: 9,
    chat: privateChat,
    forward_origin: { type: "channel", chat: { id: -100999, type: "channel", title: "Partner listings" }, message_id: 5 },
  }, false);
  assert.equal(resolved.kind, "forwarded-channel-post");
  assert.equal(resolved.source.sourceUrl, undefined);
});

test("a message forwarded from a person is treated as a new listing", () => {
  const resolved = resolveTelegramSource({
    message_id: 31,
    chat: privateChat,
    forward_origin: { type: "user" },
  }, false);
  assert.equal(resolved.kind, "direct");
  assert.equal(resolved.source.messageId, 31);
});

test("channel posts link to themselves", () => {
  const resolved = resolveTelegramSource({ message_id: 600, chat: channel }, true);
  assert.equal(resolved.kind, "channel-post");
  assert.equal(resolved.source.sourceUrl, "https://t.me/MHCoApartmentsEgypt/600");
});

test("every message of a forwarded album lands in the same draft", () => {
  const first = { message_id: 10, chat: privateChat, media_group_id: "g1", forward_origin: { type: "channel", chat: channel, message_id: 100 } };
  const second = { message_id: 11, chat: privateChat, media_group_id: "g1", forward_origin: { type: "channel", chat: channel, message_id: 101 } };
  const key = (message) => listingGroupKey(message, resolveTelegramSource(message, false).source);
  assert.equal(key(first), key(second));
});

test("separate forwarded posts become separate drafts", () => {
  const a = { message_id: 10, chat: privateChat, forward_origin: { type: "channel", chat: channel, message_id: 100 } };
  const b = { message_id: 11, chat: privateChat, forward_origin: { type: "channel", chat: channel, message_id: 101 } };
  const key = (message) => listingGroupKey(message, resolveTelegramSource(message, false).source);
  assert.notEqual(key(a), key(b));
});

test("photos, videos and media sent as files are all picked up", () => {
  const items = mediaItemsFor({
    message_id: 1,
    chat: privateChat,
    photo: [{ file_id: "small", file_size: 10 }, { file_id: "large", file_size: 900 }],
  });
  assert.deepEqual(items.map((item) => [item.kind, item.file.file_id]), [["image", "large"]]);
  assert.equal(mediaItemsFor({ message_id: 1, chat: privateChat, document: { file_id: "v", mime_type: "video/mp4" } })[0].kind, "video");
  assert.equal(mediaItemsFor({ message_id: 1, chat: privateChat, document: { file_id: "p", file_name: "flat.JPG" } })[0].kind, "image");
  assert.equal(mediaItemsFor({ message_id: 1, chat: privateChat, document: { file_id: "x", mime_type: "application/pdf" } }).length, 0);
});

test("an album caption is applied even when it arrives after the photos", () => {
  assert.equal(shouldApplyCaption(null, "2 bed in Maadi, 20,000 EGP"), true);
  assert.equal(shouldApplyCaption({ images: ["/objects/uploads/a"] }, "2 bed in Maadi, 20,000 EGP"), true);
  assert.equal(shouldApplyCaption({ telegramCaptionImported: true }, "another caption"), false);
  assert.equal(shouldApplyCaption({ images: [] }, "   "), false);
});
