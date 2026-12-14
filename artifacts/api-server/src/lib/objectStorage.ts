import type { ObjectAclPolicy } from "./objectAcl";
import { SupabaseObjectStorage } from "./supabaseObjectStorage";

export { ObjectNotFoundError } from "./storageErrors";

export interface ListingMediaStorage {
  createUpload(): Promise<{ uploadURL: string; objectPath: string }>;
  getObjectInfo(objectPath: string): Promise<{ contentType: string; size: number }>;
  assignPrivateOwner(objectPath: string, owner: string): Promise<void>;
  getPolicy(objectPath: string): Promise<ObjectAclPolicy | null>;
  canAccessObject(objectPath: string, userId?: string, publicListingMedia?: boolean): Promise<boolean>;
  serveObject(objectPath: string, rangeHeader?: string): Promise<Response>;
  deleteObject(objectPath: string): Promise<void>;
}

/** Replit's sidecar storage, loaded only when Supabase is not configured. */
class LazyReplitStorage implements ListingMediaStorage {
  private instance?: Promise<import("./replitObjectStorage").ReplitObjectStorage>;
  private get() {
    this.instance ??= import("./replitObjectStorage").then((m) => new m.ReplitObjectStorage());
    return this.instance;
  }
  async createUpload() {
    const storage = await this.get();
    const uploadURL = await storage.getObjectEntityUploadURL();
    return { uploadURL, objectPath: storage.normalizeObjectEntityPath(uploadURL) };
  }
  async getObjectInfo(path: string) { return (await this.get()).getObjectInfo(path); }
  async assignPrivateOwner(path: string, owner: string) { return (await this.get()).assignPrivateOwner(path, owner); }
  async getPolicy(path: string) { return (await this.get()).getPolicy(path); }
  async canAccessObject(path: string, userId?: string, pub = false) { return (await this.get()).canAccessObject(path, userId, pub); }
  async serveObject(path: string, range?: string) { return (await this.get()).serveObject(path, range); }
  async deleteObject(path: string) { return (await this.get()).deleteObject(path); }
}

let shared: ListingMediaStorage | undefined;

export function getListingMediaStorage(): ListingMediaStorage {
  if (shared) return shared;
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  shared = url && key
    ? new SupabaseObjectStorage(url, key, process.env.SUPABASE_STORAGE_BUCKET?.trim() || "listing-media")
    : new LazyReplitStorage();
  return shared;
}
