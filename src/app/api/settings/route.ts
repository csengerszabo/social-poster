import { NextResponse } from "next/server";
import { setSettings, type SettingKey } from "@/lib/settings";

const ALLOWED: SettingKey[] = ["meta_app_id", "meta_app_secret", "meta_config_id", "linkedin_client_id", "linkedin_client_secret", "ig_app_id", "ig_app_secret",
  "google_client_id", "google_client_secret", "tiktok_client_key", "tiktok_client_secret"];

/** Saves developer-app credentials from the Settings page. Empty fields leave the stored value unchanged. */
export async function POST(req: Request) {
  const form = await req.formData();
  const values: Partial<Record<SettingKey, string>> = {};
  for (const k of ALLOWED) {
    const v = String(form.get(k) || "").trim();
    if (v) values[k] = v;
  }
  await setSettings(values);
  return NextResponse.redirect(new URL("/settings?connected=Saved.", req.url), 303);
}
