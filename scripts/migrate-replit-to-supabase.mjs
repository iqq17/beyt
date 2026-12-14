#!/usr/bin/env node
// One-time copy of Beyt's data from Replit to Supabase.
// Run it in the Replit Shell (it needs Replit's database and storage sidecar):
//
//   TARGET_DATABASE_URL='postgresql://…supabase…' \
//   SUPABASE_URL='https://<ref>.supabase.co' \
//   SUPABASE_SERVICE_ROLE_KEY='…' \
//   node scripts/migrate-replit-to-supabase.mjs
//
// DATABASE_URL and PRIVATE_OBJECT_DIR are read from Replit's environment.
// Safe to re-run: rows are upserted and existing files are overwritten.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pg = createRequire(path.join(root, "lib/db/package.json"))("pg");
const { Storage } = createRequire(path.join(root, "artifacts/api-server/package.json"))("@google-cloud/storage");

const need = (name) => {
  const value = process.env[name]?.trim();
  if (!value) { console.error(`Missing ${name}`); process.exit(1); }
  return value;
};
const sourceUrl = need("DATABASE_URL");
const targetUrl = need("TARGET_DATABASE_URL");
const supabaseUrl = need("SUPABASE_URL").replace(/\/+$/, "");
const serviceKey = need("SUPABASE_SERVICE_ROLE_KEY");
const objectDir = need("PRIVATE_OBJECT_DIR").replace(/\/+$/, "");
const bucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || "listing-media";

const SIDECAR = "http://127.0.0.1:1106";
const gcs = new Storage({
  credentials: {
    audience: "replit", subject_token_type: "access_token", token_url: `${SIDECAR}/token`,
    type: "external_account",
    credential_source: { url: `${SIDECAR}/credential`, format: { type: "json", subject_token_field_name: "access_token" } },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

const source = new pg.Pool({ connectionString: sourceUrl });
const target = new pg.Pool({ connectionString: targetUrl, ssl: { rejectUnauthorized: false } });

async function copyTable(table, columns, key) {
  const { rows } = await source.query(`select ${columns.join(", ")} from ${table}`);
  for (const row of rows) {
    const values = columns.map((c) => row[c]);
    const placeholders = columns.map((_, i) => `$${i + 1}`).join(", ");
    const updates = columns.filter((c) => c !== key).map((c) => `${c} = excluded.${c}`).join(", ");
    await target.query(
      `insert into ${table} (${columns.join(", ")}) values (${placeholders}) on conflict (${key}) do update set ${updates}`,
      values.map((v) => (v !== null && typeof v === "object" && !(v instanceof Date) ? JSON.stringify(v) : v)),
    );
  }
  console.log(`Copied ${rows.length} rows from ${table}`);
  return rows;
}

function mediaPaths(listing) {
  const paths = [...(Array.isArray(listing.images) ? listing.images : []), listing.videoId, listing.videoCover];
  return paths.filter((p) => typeof p === "string" && /^\/objects\/uploads\/[0-9a-f-]{36}$/i.test(p));
}

async function supabasePut(key, body, contentType) {
  const response = await fetch(`${supabaseUrl}/storage/v1/object/${bucket}/${key}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, "Content-Type": contentType, "x-upsert": "true" },
    body,
  });
  if (!response.ok) throw new Error(`Upload of ${key} failed (${response.status}): ${await response.text()}`);
}

async function main() {
  await copyTable("users", ["id", "email", "first_name", "last_name", "profile_image_url", "created_at", "updated_at"], "id");
  const listings = await copyTable("rental_listings", ["id", "owner_id", "status", "listing", "created_at", "updated_at"], "id");

  const paths = [...new Set(listings.flatMap((row) => mediaPaths(row.listing)))];
  console.log(`Copying ${paths.length} media files…`);
  let copied = 0;
  let missing = 0;
  for (const objectPath of paths) {
    const id = objectPath.slice("/objects/uploads/".length);
    const [bucketName, ...rest] = `${objectDir}/uploads/${id}`.replace(/^\/+/, "").split("/");
    const file = gcs.bucket(bucketName).file(rest.join("/"));
    const [exists] = await file.exists();
    if (!exists) { missing += 1; console.warn(`  missing in Replit storage: ${objectPath}`); continue; }
    const [metadata] = await file.getMetadata();
    const [bytes] = await file.download();
    await supabasePut(`uploads/${id}`, bytes, String(metadata.contentType || "application/octet-stream"));
    let policy = { owner: listings.find((r) => mediaPaths(r.listing).includes(objectPath))?.owner_id, visibility: "private" };
    try {
      const stored = JSON.parse(metadata.metadata?.["custom:aclPolicy"] ?? "null");
      if (stored?.owner) policy = stored;
    } catch { /* keep the listing owner */ }
    await supabasePut(`acl/${id}.json`, JSON.stringify(policy), "application/json");
    copied += 1;
    if (copied % 10 === 0) console.log(`  ${copied}/${paths.length}`);
  }
  console.log(`Done. ${copied} files copied, ${missing} missing.`);
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(async () => { await source.end(); await target.end(); });
