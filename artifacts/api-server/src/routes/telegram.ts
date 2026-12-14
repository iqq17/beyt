import {
  GetTelegramWebhookStatusResponse,
  ReceiveTelegramUpdateBody,
  ReceiveTelegramUpdateResponse,
  SetupTelegramWebhookResponse,
} from "@workspace/api-zod";
import { Router, type IRouter, type Request } from "express";
import { timingSafeEqual } from "node:crypto";
import { requireBroker } from "../middlewares/requireBroker";
import {
  configureTelegramWebhook,
  getTelegramWebhookInfo,
  getTelegramWebhookSecret,
  handleTelegramUpdate,
  type TelegramUpdate,
} from "../lib/telegram-import";

const router: IRouter = Router();

function secureTokenMatches(provided: string | undefined, expected: string): boolean {
  if (!provided || provided.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

/**
 * The public address Telegram should call. A preview or deployment URL on
 * Vercel sits behind Deployment Protection, so Telegram would be refused
 * there: always prefer the site's production address.
 */
function getWebhookUrl(req: Request): string {
  const configured = process.env.PUBLIC_SITE_URL?.trim();
  const vercelProduction = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const base = configured || (vercelProduction ? `https://${vercelProduction}` : getOrigin(req));
  return new URL("/api/telegram/webhook", base).href;
}

function getOrigin(req: Request): string {
  const proto = req.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  const host = req.get("x-forwarded-host")?.split(",")[0]?.trim() || req.get("host") || "localhost";
  return `${proto}://${host}`;
}

router.post("/telegram/webhook", async (req, res) => {
  let expectedSecret: string;
  try {
    expectedSecret = getTelegramWebhookSecret();
  } catch {
    res.status(503).json({ ok: false });
    return;
  }
  if (!secureTokenMatches(req.get("x-telegram-bot-api-secret-token"), expectedSecret)) {
    res.status(401).json({ ok: false });
    return;
  }

  const parsed = ReceiveTelegramUpdateBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false });
    return;
  }

  try {
    await handleTelegramUpdate(parsed.data as unknown as TelegramUpdate);
    res.json(ReceiveTelegramUpdateResponse.parse({ ok: true }));
  } catch (error) {
    req.log.error({ errorType: error instanceof Error ? error.name : "unknown" }, "Telegram update could not be imported");
    res.status(500).json({ ok: false });
  }
});

router.post("/admin/telegram/setup", requireBroker, async (req, res) => {
  try {
    const webhookUrl = getWebhookUrl(req);
    const { username } = await configureTelegramWebhook(webhookUrl);
    res.json(SetupTelegramWebhookResponse.parse({ username, webhookUrl }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Telegram setup failed.";
    const status = message.includes("not configured") ? 503 : 502;
    req.log.error({ errorType: error instanceof Error ? error.name : "unknown" }, "Telegram webhook setup failed");
    res.status(status).json({ error: message });
  }
});

router.get("/admin/telegram/status", requireBroker, async (req, res) => {
  const expectedUrl = getWebhookUrl(req);
  try {
    const { username, info } = await getTelegramWebhookInfo();
    // Telegram keeps the last error around after deliveries recover, so only
    // a recent error, or updates piling up, counts as a live problem.
    const recentError = Boolean(info.lastErrorAt && Date.now() - Date.parse(info.lastErrorAt) < 15 * 60 * 1000);
    const healthy = info.url === expectedUrl && !recentError && info.pendingUpdates < 3;
    res.json(GetTelegramWebhookStatusResponse.parse({
      configured: true,
      username,
      expectedUrl,
      webhookUrl: info.url,
      healthy,
      pendingUpdates: info.pendingUpdates,
      lastError: info.lastError,
      lastErrorAt: info.lastErrorAt,
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("not configured")) {
      res.json(GetTelegramWebhookStatusResponse.parse({
        configured: false, expectedUrl, webhookUrl: "", healthy: false, pendingUpdates: 0,
      }));
      return;
    }
    req.log.error({ errorType: error instanceof Error ? error.name : "unknown" }, "Telegram status check failed");
    res.status(502).json({ error: "Telegram could not be reached." });
  }
});

export default router;
