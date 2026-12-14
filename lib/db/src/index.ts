import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

// DATABASE_URL, or POSTGRES_URL as set by the Supabase ↔ Vercel integration.
const rawConnectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;

if (!rawConnectionString) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

// Drop sslmode from the URL: pg would treat "require" as full CA
// verification, which Supabase's pooler certificate does not pass.
const connectionUrl = new URL(rawConnectionString);
connectionUrl.searchParams.delete("sslmode");
connectionUrl.searchParams.delete("supa");
const connectionString = connectionUrl.toString();
// Hosted Postgres (Supabase) needs TLS. Its pooler certificate is not in
// Node's default CA list, so encrypt without pinning the CA.
const useSsl = process.env.DATABASE_SSL === "true" || /\.supabase\.(co|com)\b/.test(connectionString);

export const pool = new Pool({
  connectionString,
  ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  // Serverless functions each hold their own pool, so keep it small there.
  max: process.env.VERCEL ? 3 : 10,
});
export const db = drizzle(pool, { schema });

export * from "./schema";
