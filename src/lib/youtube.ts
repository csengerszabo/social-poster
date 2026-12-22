import { env } from "./env";
import { config } from "./settings";
import { GraphError } from "./meta";
import type { Account, Post } from "./db";

/**
 * YouTube Data API v3 with a Google OAuth client the owner creates (free). Since 2 Nov 2026,
 * uploads from unverified projects are no longer forced private. The stored "token" is the
 * refresh token; a short-lived access token is fetched for every call.
 */
const SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"];

export function ytRedirectUri(): string {
  return `${env.appUrl}/api/youtube/callback`;
}

async function creds() {
  const id = await config("google_client_id", "GOOGLE_CLIENT_ID");
  const secret = await config("google_client_secret", "GOOGLE_CLIENT_SECRET");
  if (!id || !secret) throw new GraphError("Google app isn't set up yet (Settings > Developer apps).");
  return { id, secret };
}

export async function ytLoginUrl(state: string): Promise<string> {
  const c = await creds();
  const qs = new URLSearchParams({
    client_id: c.id, redirect_uri: ytRedirectUri(), response_type: "code", scope: SCOPES.join(" "),
    access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${qs}`;
}

async function token(params: Record<string, string>) {
  const c = await creds();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", cache: "no-store",
    body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, ...params }),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const transient = res.status >= 500;
    throw new GraphError(j.error === "invalid_grant" ? "YouTube access was revoked or expired. Reconnect YouTube." : `Google: ${j.error_description || j.error || res.status}`, undefined, undefined, transient);
  }
  return j as { access_token: string; refresh_token?: string; expires_in: number };
}

export async function ytExchange(code: string) {
  const t = await token({ code, grant_type: "authorization_code", redirect_uri: ytRedirectUri() });
  if (!t.refresh_token) throw new GraphError("Google didn't return a refresh token. Remove the app at myaccount.google.com/permissions and connect again.");
  return { access: t.access_token, refresh: t.refresh_token };
}

export async function ytAccess(refresh: string): Promise<string> {
  return (await token({ refresh_token: refresh, grant_type: "refresh_token" })).access_token;
}

async function api<T = any>(url: string, access: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, { ...init, cache: "no-store", headers: { ...(init.headers || {}), Authorization: `Bearer ${access}` } });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = j.error?.message || `YouTube ${res.status}`;
    throw new GraphError(msg, res.status, undefined, res.status >= 500 || res.status === 429);
  }
  return j as T;
}

export async function ytChannel(access: string) {
  const j = await api<{ items?: any[] }>("https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true", access);
  const ch = j.items?.[0];
  if (!ch) throw new GraphError("This Google account has no YouTube channel.");
  return {
    id: ch.id as string, title: ch.snippet?.title as string, handle: (ch.snippet?.customUrl as string | undefined)?.replace(/^@/, "") ?? null,
    picture: ch.snippet?.thumbnails?.default?.url as string | undefined, subscribers: Number(ch.statistics?.subscriberCount || 0),
  };
}

/** Title: the post's title, else the caption's first line. Description: the caption. */
export function ytTitle(post: Pick<Post, "title" | "caption">): string {
  const t = (post.title || post.caption.split("\n")[0] || "Video").trim();
  return t.length > 100 ? `${t.slice(0, 97)}...` : t;
}

export async function ytPublish(account: Account, post: Post) {
  const video = post.media.find((m) => m.kind === "video");
  if (!video) throw new GraphError("YouTube needs a video.");
  const access = await ytAccess(account.access_token);
  const file = await fetch(video.url, { cache: "no-store" });
  if (!file.ok) throw new GraphError(`Couldn't read the video (${file.status}).`, undefined, undefined, true);
  const bytes = await file.arrayBuffer();
  const type = file.headers.get("content-type") || "video/mp4";
  const tags = [...new Set((post.caption.match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.slice(1)))].slice(0, 15);

  const init = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST", cache: "no-store",
    headers: {
      Authorization: `Bearer ${access}`, "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(bytes.byteLength), "X-Upload-Content-Type": type,
    },
    body: JSON.stringify({
      snippet: { title: ytTitle(post), description: post.caption.slice(0, 5000), tags, categoryId: "22" },
      status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
    }),
  });
  if (!init.ok) {
    const j: any = await init.json().catch(() => ({}));
    throw new GraphError(j.error?.message || `YouTube upload ${init.status}`, init.status, undefined, init.status >= 500 || init.status === 429);
  }
  const location = init.headers.get("location");
  if (!location) throw new GraphError("YouTube didn't return an upload URL.", undefined, undefined, true);
  const up = await api<{ id: string }>(location, access, { method: "PUT", headers: { "Content-Type": type }, body: bytes });
  return { state: "published" as const, remoteId: up.id, permalink: `https://youtu.be/${up.id}` };
}
