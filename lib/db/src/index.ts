import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

const connectionString = process.env.DATABASE_URL;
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
