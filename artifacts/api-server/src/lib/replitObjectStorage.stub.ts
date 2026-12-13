// Used in the Vercel build, where listing media lives in Supabase Storage.
export class ReplitObjectStorage {
  constructor() {
    throw new Error("Media storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  }
}
