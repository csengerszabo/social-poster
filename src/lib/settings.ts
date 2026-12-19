import { db } from "./db";

/**
 * App configuration stored in the database instead of environment variables, so secrets can be
 * entered once on the Settings page instead of in the hosting dashboard.
 */
export type SettingKey =
  | "password_hash" | "session_secret"
  | "meta_app_id" | "meta_app_secret" | "meta_config_id"
  | "linkedin_client_id" | "linkedin_client_secret" | "mcp_key";

let cache: { at: number; values: Record<string, unknown> } | null = null;
const TTL_MS = 30_000;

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
  return typeof v === "string" && v ? v : null;
}

export async function setSettings(values: Partial<Record<SettingKey, string>>): Promise<void> {
  const rows = Object.entries(values)
    .filter(([, v]) => v !== undefined)
    .map(([key, value]) => ({ key, value, updated_at: new Date().toISOString() }));
  if (!rows.length) return;
  const { error } = await db().from("app_settings").upsert(rows, { onConflict: "key" });
  if (error) throw new Error(error.message);
  cache = null;
}

/** Env var wins (if set), otherwise the database value. */
export async function config(key: SettingKey, envName: string): Promise<string | null> {
  return process.env[envName] || (await getSetting(key));
}
