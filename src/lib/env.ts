// Public Supabase values (safe to ship in the browser bundle). Env vars override them.
const DEFAULT_SUPABASE_URL = "https://fwkceocbhkvfaizzykjn.supabase.co";
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_cOSCc2p1QoeUzGLAwXzdVA_Hz1s8jQg";

export const PUBLIC_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL;
export const PUBLIC_SUPABASE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_PUBLISHABLE_KEY;

export const env = {
  get supabaseUrl() { return process.env.SUPABASE_URL || PUBLIC_SUPABASE_URL; },
  /** Accepts the names the Supabase <-> Vercel integration sets, too. */
  get supabaseSecretKey() {
    const v = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!v) throw new Error("Missing SUPABASE_SECRET_KEY (connect Supabase to the Vercel project).");
    return v;
  },
  get graphVersion() { return process.env.META_GRAPH_VERSION || "v26.0"; },
  get linkedinVersion() { return process.env.LINKEDIN_VERSION || "202605"; },
  get timezone() { return process.env.APP_TIMEZONE || "Europe/Budapest"; },
  get appUrl() {
    if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
    if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
    return "http://localhost:3000";
  },
};
