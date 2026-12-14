import {
  ListBrokerListingsResponse,
  ListPublishedListingsResponse,
  SaveBrokerListingBody,
  SaveBrokerListingResponse,
} from "@workspace/api-zod";
import { db, rentalListingsTable } from "@workspace/db";
import { and, eq, ne } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { requireBroker } from "../middlewares/requireBroker";
import { ObjectNotFoundError, getListingMediaStorage } from "../lib/objectStorage";

const router: IRouter = Router();
const storage = getListingMediaStorage();
const mediaPathPattern = /^\/objects\/uploads\/[0-9a-f-]{36}$/i;

function getMediaPaths(listing: Record<string, unknown>): string[] {
  const images = Array.isArray(listing.images) ? listing.images.filter((value): value is string => typeof value === "string") : [];
  return [...images, listing.videoId, listing.videoCover]
    .filter((value): value is string => typeof value === "string" && value.length > 0);
}

function toDateOnly(value: unknown): string | undefined {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return undefined;
}

function toManagedRecord(row: typeof rentalListingsTable.$inferSelect) {
  const listing = row.listing as Record<string, unknown>;
  return {
    listing: {
      ...listing,
      availableFrom: toDateOnly(listing.availableFrom),
    },
    status: row.status,
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function removeUnreferencedMedia(paths: string[], excludingListingId?: string) {
  const uniquePaths = [...new Set(paths.filter((path) => mediaPathPattern.test(path)))];
  if (!uniquePaths.length) return;
  const rows = await db.select({ id: rentalListingsTable.id, listing: rentalListingsTable.listing }).from(rentalListingsTable);
  const referenced = new Set<string>();
  for (const row of rows) {
    if (row.id === excludingListingId) continue;
    for (const path of getMediaPaths(row.listing as Record<string, unknown>)) referenced.add(path);
  }
  await Promise.all(uniquePaths.filter((path) => !referenced.has(path)).map(async (path) => {
    try {
      await storage.deleteObject(path);
    } catch (error) {
      if (!(error instanceof ObjectNotFoundError)) throw error;
    }
  }));
}

router.get("/listings", async (req, res) => {
  try {
    const rows = await db.select({ listing: rentalListingsTable.listing })
      .from(rentalListingsTable)
      .where(eq(rentalListingsTable.status, "published"))
      .orderBy(rentalListingsTable.updatedAt);
    const data = ListPublishedListingsResponse.parse(rows.map((row) => row.listing));
    res.json(data.map((listing) => ({
      ...listing,
      availableFrom: toDateOnly(listing.availableFrom),
      verifiedAt: undefined,
      sampleOnly: false,
    })));
  } catch (error) {
    req.log.error({ err: error }, "Could not load published listings");
    res.status(500).json({ error: "Published listings could not be loaded." });
  }
});

router.get("/admin/listings", requireBroker, async (req, res) => {
  const ownerId = req.user!.id;
  try {
    const rows = await db.select().from(rentalListingsTable)
      .where(eq(rentalListingsTable.ownerId, ownerId))
      .orderBy(rentalListingsTable.updatedAt);
    res.json(ListBrokerListingsResponse.parse(rows.map(toManagedRecord)).map((record) => ({
      ...record,
      listing: { ...record.listing, availableFrom: toDateOnly(record.listing.availableFrom) },
      updatedAt: record.updatedAt.toISOString(),
    })));
  } catch (error) {
    req.log.error({ err: error }, "Could not load broker listings");
    res.status(500).json({ error: "Your listings could not be loaded." });
  }
});

router.put("/admin/listings", requireBroker, async (req, res) => {
  const ownerId = req.user!.id;
  const parsed = SaveBrokerListingBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Check the listing details and try again." });
    return;
  }

  const { status } = parsed.data;
  const input = parsed.data.listing;
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(input.id)) {
    res.status(400).json({ error: "Invalid listing ID." });
    return;
  }
  if (status === "published" && (
    !input.area.trim() || !Number.isFinite(input.monthlyRent) || input.monthlyRent <= 0 ||
    !Number.isInteger(input.bedrooms) || input.bedrooms < 0 ||
    (!input.images.length && !input.videoId)
  )) {
    res.status(400).json({ error: "Add a photo or video, area, monthly rent and bedroom count before publishing." });
    return;
  }

  const listing: Record<string, unknown> = {
    ...input,
    area: input.area.trim(),
    availableFrom: toDateOnly(input.availableFrom),
    verifiedAt: undefined,
    sampleOnly: false,
  };
  const mediaPaths = getMediaPaths(listing);
  if (mediaPaths.some((path) => !mediaPathPattern.test(path))) {
    res.status(400).json({ error: "Upload listing media again before saving." });
    return;
  }
  try {
    for (const path of new Set(mediaPaths)) {
      const policy = await storage.getPolicy(path);
      if (!policy || policy.owner !== ownerId) {
        res.status(403).json({ error: "One or more uploaded files do not belong to this broker account." });
        return;
      }
    }

    const [existing] = await db.select().from(rentalListingsTable)
      .where(eq(rentalListingsTable.id, input.id)).limit(1);
    if (existing && existing.ownerId !== ownerId) {
      res.status(404).json({ error: "Listing not found." });
      return;
    }

    let saved: typeof rentalListingsTable.$inferSelect;
    if (existing) {
      const [row] = await db.update(rentalListingsTable)
        .set({ listing, status, updatedAt: new Date() })
        .where(and(eq(rentalListingsTable.id, input.id), eq(rentalListingsTable.ownerId, ownerId)))
        .returning();
      if (!row) {
        res.status(409).json({ error: "The listing changed before it could be saved. Reload and try again." });
        return;
      }
      saved = row;
    } else {
      const [row] = await db.insert(rentalListingsTable)
        .values({ id: input.id, ownerId, listing, status })
        .returning();
      saved = row;
    }

    const oldPaths = existing ? getMediaPaths(existing.listing as Record<string, unknown>) : [];
    await removeUnreferencedMedia(oldPaths.filter((path) => !mediaPaths.includes(path)), saved.id);
    const record = toManagedRecord(saved);
    const data = SaveBrokerListingResponse.parse(record);
    res.json({
      ...data,
      listing: { ...data.listing, availableFrom: toDateOnly(data.listing.availableFrom) },
      updatedAt: data.updatedAt.toISOString(),
    });
  } catch (error) {
    req.log.error({ err: error }, "Could not save broker listing");
    res.status(500).json({ error: "The listing could not be saved. Please try again." });
  }
});

router.delete("/admin/listings/:listingId", requireBroker, async (req, res) => {
  const listingId = Array.isArray(req.params.listingId) ? req.params.listingId[0] : req.params.listingId;
  if (!listingId) {
    res.status(404).json({ error: "Listing not found." });
    return;
  }
  const ownerId = req.user!.id;
  try {
    const [existing] = await db.select().from(rentalListingsTable)
      .where(and(eq(rentalListingsTable.id, listingId), eq(rentalListingsTable.ownerId, ownerId)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Listing not found." });
      return;
    }
    await db.delete(rentalListingsTable).where(and(
      eq(rentalListingsTable.id, listingId),
      eq(rentalListingsTable.ownerId, ownerId),
    ));
    await removeUnreferencedMedia(getMediaPaths(existing.listing as Record<string, unknown>));
    res.status(204).end();
  } catch (error) {
    req.log.error({ err: error }, "Could not delete broker listing");
    res.status(500).json({ error: "The listing could not be deleted. Please try again." });
  }
});

export default router;
