import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { File, Storage } from "@google-cloud/storage";
import { ObjectNotFoundError } from "./storageErrors";
import { getObjectAclPolicy, setObjectAclPolicy, type ObjectAclPolicy } from "./objectAcl";

const SIDECAR = "http://127.0.0.1:1106";

export const objectStorageClient = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${SIDECAR}/token`,
    type: "external_account",
    credential_source: {
      url: `${SIDECAR}/credential`,
      format: { type: "json", subject_token_field_name: "access_token" },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

export class ReplitObjectStorage {
  getPrivateObjectDir(): string {
    const dir = process.env.PRIVATE_OBJECT_DIR?.trim();
    if (!dir) throw new Error("Private object storage is not configured.");
    return dir.replace(/\/+$/, "");
  }

  async getObjectEntityUploadURL(): Promise<string> {
    const fullPath = `${this.getPrivateObjectDir()}/uploads/${randomUUID()}`;
    const { bucketName, objectName } = parseObjectPath(fullPath);
    const response = await fetch(`${SIDECAR}/object-storage/signed-object-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bucket_name: bucketName,
        object_name: objectName,
        method: "PUT",
        expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Could not create the upload URL (${response.status}).`);
    const result = await response.json() as { signed_url?: unknown };
    if (typeof result.signed_url !== "string") throw new Error("Storage returned an invalid upload URL.");
    return result.signed_url;
  }

  normalizeObjectEntityPath(rawPath: string): string {
    if (!rawPath.startsWith("https://storage.googleapis.com/")) return rawPath;
    const rawObjectPath = new URL(rawPath).pathname;
    const objectDirectory = `${this.getPrivateObjectDir()}/`;
    if (!rawObjectPath.startsWith(objectDirectory)) throw new Error("Upload URL is outside the private object directory.");
    return `/objects/${rawObjectPath.slice(objectDirectory.length)}`;
  }

  async getObjectEntityFile(objectPath: string): Promise<File> {
    if (!objectPath.startsWith("/objects/uploads/") || objectPath.includes("..")) throw new ObjectNotFoundError();
    const fullPath = `${this.getPrivateObjectDir()}/${objectPath.slice("/objects/".length)}`;
    const { bucketName, objectName } = parseObjectPath(fullPath);
    const file = objectStorageClient.bucket(bucketName).file(objectName);
    const [exists] = await file.exists();
    if (!exists) throw new ObjectNotFoundError();
    return file;
  }

  async assignPrivateOwner(objectPath: string, owner: string): Promise<void> {
    const file = await this.getObjectEntityFile(objectPath);
    await setObjectAclPolicy(file, { owner, visibility: "private" });
  }

  async getPolicy(objectPath: string): Promise<ObjectAclPolicy | null> {
    return getObjectAclPolicy(await this.getObjectEntityFile(objectPath));
  }

  async canAccessObject(objectPath: string, userId?: string, publicListingMedia = false): Promise<boolean> {
    const file = await this.getObjectEntityFile(objectPath);
    const { canAccessObject } = await import("./objectAcl");
    return canAccessObject({ userId, file, publicListingMedia });
  }

  async getObjectInfo(objectPath: string): Promise<{ contentType: string; size: number }> {
    const [metadata] = await (await this.getObjectEntityFile(objectPath)).getMetadata();
    return { contentType: String(metadata.contentType || ""), size: Number(metadata.size || 0) };
  }

  async serveObject(objectPath: string, rangeHeader?: string): Promise<Response> {
    return this.downloadObject(await this.getObjectEntityFile(objectPath), rangeHeader);
  }

  async getObjectMetadata(objectPath: string) {
    const file = await this.getObjectEntityFile(objectPath);
    const [metadata] = await file.getMetadata();
    return { file, metadata };
  }

  async downloadObject(file: File, rangeHeader?: string): Promise<Response> {
    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size || 0);
    const headers = new Headers({
      "Content-Type": String(metadata.contentType || "application/octet-stream"),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
    });
    if (size > 0) headers.set("Content-Length", String(size));

    let start: number | undefined;
    let end: number | undefined;
    let status = 200;
    if (rangeHeader && size > 0) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (!match || (!match[1] && !match[2])) {
        headers.set("Content-Range", `bytes */${size}`);
        return new Response(null, { status: 416, headers });
      }
      if (!match[1]) {
        const suffixLength = Number(match[2]);
        start = Math.max(0, size - suffixLength);
        end = size - 1;
      } else {
        start = Number(match[1]);
        end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
      }
      if (start >= size || start > end) {
        headers.set("Content-Range", `bytes */${size}`);
        return new Response(null, { status: 416, headers });
      }
      status = 206;
      headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
      headers.set("Content-Length", String(end - start + 1));
    }
    const nodeStream = file.createReadStream(start === undefined ? undefined : { start, end });
    const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
    return new Response(webStream, { status, headers });
  }

  async deleteObject(objectPath: string): Promise<void> {
    const file = await this.getObjectEntityFile(objectPath);
    await file.delete({ ignoreNotFound: true });
  }
}

function parseObjectPath(path: string): { bucketName: string; objectName: string } {
  const parts = path.replace(/^\/+/, "").split("/");
  if (parts.length < 2 || !parts[0] || !parts.slice(1).join("/")) {
    throw new Error("Invalid private object path.");
  }
  return { bucketName: parts[0], objectName: parts.slice(1).join("/") };
}
