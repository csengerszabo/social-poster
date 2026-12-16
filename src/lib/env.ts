function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

export const env = {
  get supabaseUrl() { return req("NEXT_PUBLIC_SUPABASE_URL"); },
  get supabaseSecretKey() { return req("SUPABASE_SECRET_KEY"); },
  get metaAppId() { return req("META_APP_ID"); },
  get metaAppSecret() { return req("META_APP_SECRET"); },
  get metaConfigId() { return process.env.META_LOGIN_CONFIG_ID || ""; },
  get graphVersion() { return process.env.META_GRAPH_VERSION || "v26.0"; },
  get appPassword() { return req("APP_PASSWORD"); },
  /** Falls back to a value derived from two other secrets, so one less secret has to be configured. */
  get sessionSecret() { return process.env.SESSION_SECRET || `${req("SUPABASE_SECRET_KEY")}|${req("APP_PASSWORD")}`; },
  get timezone() { return process.env.APP_TIMEZONE || "Europe/Budapest"; },
  get appUrl() {
    if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
    if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
    return "http://localhost:3000";
  },
};


