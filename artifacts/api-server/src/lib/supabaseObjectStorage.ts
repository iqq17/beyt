import { randomUUID } from "node:crypto";
import { ObjectNotFoundError } from "./storageErrors";
import type { ObjectAclPolicy } from "./objectAcl";

const OBJECT_PREFIX = "/objects/uploads/";

/**
 * Listing media in a private Supabase Storage bucket. Uses the Storage REST
 * API with the service-role key, so it needs no extra dependency. Each file
 * keeps its owner in a small `acl/<id>.json` object next to it.
 */
export class SupabaseObjectStorage {
  private readonly base: string;
  private readonly bucket: string;
  private readonly key: string;

  constructor(url: string, serviceKey: string, bucket: string) {
    this.base = `${url.replace(/\/+$/, "")}/storage/v1`;
    this.bucket = bucket;
    this.key = serviceKey;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Bearer ${this.key}`, apikey: this.key, ...extra };
  }

  private objectKey(objectPath: string): string {
    if (!objectPath.startsWith(OBJECT_PREFIX) || objectPath.includes("..")) throw new ObjectNotFoundError();
    const id = objectPath.slice(OBJECT_PREFIX.length);
    if (!id || id.includes("/")) throw new ObjectNotFoundError();
    return `uploads/${id}`;
  }

  private aclKey(objectPath: string): string {
    return this.objectKey(objectPath).replace(/^uploads\//, "acl/") + ".json";
  }

  async createUpload(): Promise<{ uploadURL: string; objectPath: string }> {
    const id = randomUUID();
    const response = await fetch(`${this.base}/object/upload/sign/${this.bucket}/uploads/${id}`, {
      method: "POST",
      headers: this.headers({ "Content-Type": "application/json" }),
      body: "{}",
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Could not create the upload URL (${response.status}).`);
    const result = await response.json() as { url?: unknown };
    if (typeof result.url !== "string") throw new Error("Storage returned an invalid upload URL.");
    return { uploadURL: `${this.base}${result.url}`, objectPath: `${OBJECT_PREFIX}${id}` };
  }

  async getObjectInfo(objectPath: string): Promise<{ contentType: string; size: number }> {
    const response = await fetch(`${this.base}/object/info/${this.bucket}/${this.objectKey(objectPath)}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 404 || response.status === 400) throw new ObjectNotFoundError();
    if (!response.ok) throw new Error(`Could not read the uploaded file (${response.status}).`);
    const info = await response.json() as {
      size?: unknown; content_type?: unknown; contentType?: unknown;
      metadata?: { size?: unknown; mimetype?: unknown } | null;
    };
    const contentType = String(info.content_type ?? info.contentType ?? info.metadata?.mimetype ?? "");
    return {
      contentType: contentType.split(";")[0]!.trim(),
      size: Number(info.size ?? info.metadata?.size ?? 0),
    };
  }

  async assignPrivateOwner(objectPath: string, owner: string): Promise<void> {
    await this.getObjectInfo(objectPath);
    const policy: ObjectAclPolicy = { owner, visibility: "private" };
    const response = await fetch(`${this.base}/object/${this.bucket}/${this.aclKey(objectPath)}`, {
      method: "POST",
      headers: this.headers({ "Content-Type": "application/json", "x-upsert": "true" }),
      body: JSON.stringify(policy),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Could not save the file owner (${response.status}).`);
  }

  async getPolicy(objectPath: string): Promise<ObjectAclPolicy | null> {
    await this.getObjectInfo(objectPath);
    const response = await fetch(`${this.base}/object/authenticated/${this.bucket}/${this.aclKey(objectPath)}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) return null;
    try {
      const parsed = await response.json() as Partial<ObjectAclPolicy>;
      if (typeof parsed.owner === "string" && (parsed.visibility === "private" || parsed.visibility === "public")) {
        return { owner: parsed.owner, visibility: parsed.visibility };
      }
    } catch { /* fall through */ }
    return null;
  }

  async canAccessObject(objectPath: string, userId?: string, publicListingMedia = false): Promise<boolean> {
    const policy = await this.getPolicy(objectPath);
    if (policy?.visibility === "public" || publicListingMedia) return true;
    return Boolean(userId && policy?.owner === userId);
  }

  /** Redirects to a short-lived signed URL; Supabase serves ranges for video. */
  async serveObject(objectPath: string): Promise<Response> {
    const key = this.objectKey(objectPath);
    const response = await fetch(`${this.base}/object/sign/${this.bucket}/${key}`, {
      method: "POST",
      headers: this.headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ expiresIn: 3600 }),
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 404 || response.status === 400) throw new ObjectNotFoundError();
    if (!response.ok) throw new Error(`Could not sign the media URL (${response.status}).`);
    const result = await response.json() as { signedURL?: unknown };
    if (typeof result.signedURL !== "string") throw new Error("Storage returned an invalid media URL.");
    return new Response(null, {
      status: 302,
      headers: { Location: `${this.base}${result.signedURL}`, "Cache-Control": "private, max-age=300" },
    });
  }

  async deleteObject(objectPath: string): Promise<void> {
    const response = await fetch(`${this.base}/object/${this.bucket}`, {
      method: "DELETE",
      headers: this.headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ prefixes: [this.objectKey(objectPath), this.aclKey(objectPath)] }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok && response.status !== 404) throw new Error(`Could not delete the file (${response.status}).`);
  }
}
