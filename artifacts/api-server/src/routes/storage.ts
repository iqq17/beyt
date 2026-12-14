import {
  CompleteMediaUploadBody,
  CompleteMediaUploadResponse,
  RequestUploadUrlBody,
  RequestUploadUrlResponse,
} from "@workspace/api-zod";
import { Router, type IRouter } from "express";
import { Readable } from "node:stream";
import { db, rentalListingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireBroker } from "../middlewares/requireBroker";
import { ObjectNotFoundError, getListingMediaStorage } from "../lib/objectStorage";

const router: IRouter = Router();
const storage = getListingMediaStorage();
const allowedTypes = new Set([
  "image/jpeg", "image/png", "image/webp",
  "video/mp4", "video/webm", "video/quicktime",
]);
const maxVideoSize = 50 * 1024 * 1024;
const maxImageSize = 15 * 1024 * 1024;
const objectPathPattern = /^\/objects\/uploads\/[0-9a-f-]{36}$/i;

router.post("/storage/uploads/request-url", requireBroker, async (req, res) => {
  const parsed = RequestUploadUrlBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Choose a supported photo or video to upload." });
    return;
  }
  const metadata = parsed.data;
  const isVideo = metadata.contentType.startsWith("video/");
  if (!allowedTypes.has(metadata.contentType) || metadata.size > (isVideo ? maxVideoSize : maxImageSize)) {
    res.status(400).json({ error: "Photos must be under 15 MB and videos under 50 MB." });
    return;
  }

  try {
    const { uploadURL, objectPath } = await storage.createUpload();
    res.json(RequestUploadUrlResponse.parse({ uploadURL, objectPath, metadata }));
  } catch (error) {
    req.log.error({ err: error }, "Could not create a media upload URL");
    res.status(503).json({ error: "Media upload is temporarily unavailable. Please try again." });
  }
});

router.post("/storage/uploads/complete", requireBroker, async (req, res) => {
  const parsed = CompleteMediaUploadBody.safeParse(req.body);
  if (!parsed.success || !objectPathPattern.test(parsed.data.objectPath)) {
    res.status(400).json({ error: "Invalid uploaded media path." });
    return;
  }

  try {
    const { contentType, size } = await storage.getObjectInfo(parsed.data.objectPath);
    const isVideo = contentType.startsWith("video/");
    if (
      !allowedTypes.has(contentType) ||
      size < 1 ||
      size > (isVideo ? maxVideoSize : maxImageSize)
    ) {
      await storage.deleteObject(parsed.data.objectPath).catch(() => undefined);
      res.status(400).json({ error: "The uploaded file type or size is not supported." });
      return;
    }

    await storage.assignPrivateOwner(parsed.data.objectPath, req.user!.id);
    res.json(CompleteMediaUploadResponse.parse({ objectPath: parsed.data.objectPath }));
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "The upload was not found. Please upload it again." });
      return;
    }
    req.log.error({ err: error }, "Could not complete media upload");
    res.status(500).json({ error: "The upload could not be verified. Please try again." });
  }
});

router.get("/storage/objects/*objectPath", async (req, res) => {
  const suffix = req.params.objectPath;
  const objectPath = `/objects/${Array.isArray(suffix) ? suffix.join("/") : suffix}`;
  try {
    const published = await db.select({ listing: rentalListingsTable.listing })
      .from(rentalListingsTable)
      .where(eq(rentalListingsTable.status, "published"));
    const publicListingMedia = published.some(({ listing }) => {
      const value = listing as Record<string, unknown>;
      const images = Array.isArray(value.images) ? value.images : [];
      return images.includes(objectPath) || value.videoId === objectPath || value.videoCover === objectPath;
    });
    const userId = req.isAuthenticated() ? req.user.id : undefined;
    if (!await storage.canAccessObject(objectPath, userId, publicListingMedia)) {
      res.status(403).json({ error: "This media is not available." });
      return;
    }

    const response = await storage.serveObject(objectPath, req.headers.range);
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (publicListingMedia) res.setHeader("Cache-Control", "public, max-age=60");
    res.status(response.status);
    if (response.body) {
      Readable.fromWeb(response.body as import("node:stream/web").ReadableStream).pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    if (error instanceof ObjectNotFoundError) {
      res.status(404).json({ error: "Media not found." });
      return;
    }
    req.log.error({ err: error }, "Could not serve listing media");
    res.status(500).json({ error: "Media could not be loaded." });
  }
});

export default router;
