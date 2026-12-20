import { env } from "./env";
import { config } from "./settings";
import { GraphError } from "./meta";

/**
 * "Instagram API with Instagram Login": connects a Creator or Business Instagram account directly,
 * without a Facebook Page. Its tokens start with "IG", and graph() sends them to graph.instagram.com.
 * Long-lived tokens last 60 days and are refreshed by the daily sync.
 */
export const IG_SCOPES = [
  "instagram_business_basic",
  "instagram_business_content_publish",
  "instagram_business_manage_insights",
  "instagram_business_manage_comments",
];

export function igRedirectUri(): string {
  return `${env.appUrl}/api/instagram/callback`;
}

async function igCreds() {
  const id = await config("ig_app_id", "IG_APP_ID");
  const secret = await config("ig_app_secret", "IG_APP_SECRET");
  if (!id || !secret) throw new GraphError("Instagram app isn't set up yet (Settings > Developer apps).");
  return { id, secret };
}

export async function igLoginUrl(state: string): Promise<string> {
  const c = await igCreds();
  const qs = new URLSearchParams({
    client_id: c.id, redirect_uri: igRedirectUri(), response_type: "code", scope: IG_SCOPES.join(","), state,
  });
  return `https://www.instagram.com/oauth/authorize?${qs}`;
}

async function json(res: Response) {
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || j.error || j.error_message) {
    const e = j.error || {};
    throw new GraphError(e.message || j.error_message || `Instagram ${res.status}`, e.code);
  }
  return j;
}

/** Code → long-lived (60-day) token. */
export async function igExchange(code: string): Promise<{ token: string; userId: string; expiresAt: Date }> {
  const c = await igCreds();
  const body = new URLSearchParams({
    client_id: c.id, client_secret: c.secret, grant_type: "authorization_code", redirect_uri: igRedirectUri(), code,
  });
  const short = await json(await fetch("https://api.instagram.com/oauth/access_token", { method: "POST", body, cache: "no-store" }));
  const qs = new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: c.secret, access_token: short.access_token });
  const long = await json(await fetch(`https://graph.instagram.com/access_token?${qs}`, { cache: "no-store" }));
  return {
    token: long.access_token, userId: String(short.user_id),
    expiresAt: new Date(Date.now() + (long.expires_in || 5_184_000) * 1000),
  };
}

export async function igRefresh(token: string): Promise<{ token: string; expiresAt: Date }> {
  const qs = new URLSearchParams({ grant_type: "ig_refresh_token", access_token: token });
  const j = await json(await fetch(`https://graph.instagram.com/refresh_access_token?${qs}`, { cache: "no-store" }));
  return { token: j.access_token, expiresAt: new Date(Date.now() + (j.expires_in || 5_184_000) * 1000) };
}

export async function igProfile(token: string) {
  const qs = new URLSearchParams({ fields: "user_id,username,name,profile_picture_url", access_token: token });
  return json(await fetch(`https://graph.instagram.com/${env.graphVersion}/me?${qs}`, { cache: "no-store" })) as Promise<{
    user_id: string; username: string; name?: string; profile_picture_url?: string;
  }>;
}
