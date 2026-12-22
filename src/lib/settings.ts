import { db } from "./db";
import { open, seal } from "./secretbox";

/**
 * App configuration stored in the database instead of environment variables, so secrets can be
 * entered once on the Settings page instead of in the hosting dashboard.
 */
export type SettingKey =
  | "password_hash" | "session_secret"
  | "meta_app_id" | "meta_app_secret" | "meta_config_id"
  | "linkedin_client_id" | "linkedin_client_secret" | "mcp_key"
  | "totp_secret" | "totp_pending" | "totp_last_step" | "login_guard"
  | "ig_app_id" | "ig_app_secret"
  | "google_client_id" | "google_client_secret" | "tiktok_client_key" | "tiktok_client_secret";

/** Stored encrypted (see secretbox.ts); everything else is not secret. */
const SECRET: ReadonlySet<SettingKey> = new Set<SettingKey>([
  "session_secret", "meta_app_secret", "linkedin_client_secret", "mcp_key", "totp_secret", "totp_pending", "ig_app_secret",
  "google_client_secret", "tiktok_client_secret",
]);

let cache: { at: number; values: Record<string, unknown> } | null = null;
const TTL_MS = 30_000;

/** Forget cached values (another server instance may have just changed them). */
export function dropSettingsCache(): void {
  cache = null;
}

export async function getSettings(): Promise<Record<string, unknown>> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.values;
  const { data, error } = await db().from("app_settings").select("key,value");
  if (error) throw new Error(`Settings: ${error.message}`);
  const values = Object.fromEntries((data || []).map((r) => [r.key, r.value]));
  cache = { at: Date.now(), values };
  return values;
}

export async function getSetting(key: SettingKey): Promise<string | null> {
  const v = (await getSettings())[key];
  if (typeof v !== "string" || !v) return null;
  return SECRET.has(key) ? open(v) : v;
}

export async function setSettings(values: Partial<Record<SettingKey, string>>): Promise<void> {
  const rows = [];
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    const stored = value && SECRET.has(key as SettingKey) ? await seal(value) : value;
    rows.push({ key, value: stored, updated_at: new Date().toISOString() });
  }
  if (!rows.length) return;
  const { error } = await db().from("app_settings").upsert(rows, { onConflict: "key" });
  if (error) throw new Error(error.message);
  cache = null;
}

/** Env var wins (if set), otherwise the database value. */
export async function config(key: SettingKey, envName: string): Promise<string | null> {
  return process.env[envName] || (await getSetting(key));
}
