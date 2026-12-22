import { env } from "./env";
import { config } from "./settings";
import { GraphError } from "./meta";
import { seal } from "./secretbox";
import { db, type Account, type Post } from "./db";

/**
 * TikTok Content Posting API, "upload" route (scope video.upload): the video lands in the creator's
 * TikTok inbox as a draft, and they finish the post (caption, sound, Post) in the TikTok app.
 * Direct posting from unaudited apps is private-only, so drafts are the useful option.
 * The stored token is JSON {r: refresh token, a: access token, e: access expiry ms}, sealed.
 */
const SCOPES = ["user.info.basic", "video.upload"];

export function ttRedirectUri(): string {
  return `${env.appUrl}/api/tiktok/callback`;
}

async function creds() {
  const key = await config("tiktok_client_key", "TIKTOK_CLIENT_KEY");
  const secret = await config("tiktok_client_secret", "TIKTOK_CLIENT_SECRET");
  if (!key || !secret) throw new GraphError("TikTok app isn't set up yet (Settings > Developer apps).");
  return { key, secret };
}

export async function ttLoginUrl(state: string): Promise<string> {
  const c = await creds();
  const qs = new URLSearchParams({ client_key: c.key, scope: SCOPES.join(","), response_type: "code", redirect_uri: ttRedirectUri(), state });
  return `https://www.tiktok.com/v2/auth/authorize/?${qs}`;
}

type Tokens = { r: string; a: string; e: number };

async function oauth(params: Record<string, string>) {
  const c = await creds();
  const res = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST", cache: "no-store", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_key: c.key, client_secret: c.secret, ...params }),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || j.error) {
    throw new GraphError(j.error === "invalid_grant" ? "TikTok access expired. Reconnect TikTok." : `TikTok: ${j.error_description || j.error || res.status}`, undefined, undefined, res.status >= 500);
  }
  return j as { access_token: string; refresh_token: string; expires_in: number; refresh_expires_in: number; open_id: string };
}

export async function ttExchange(code: string) {
  const t = await oauth({ code, grant_type: "authorization_code", redirect_uri: ttRedirectUri() });
  return {
    openId: t.open_id,
    tokens: { r: t.refresh_token, a: t.access_token, e: Date.now() + t.expires_in * 1000 } as Tokens,
    refreshExpiresAt: new Date(Date.now() + t.refresh_expires_in * 1000),
  };
}

export async function sealTokens(t: Tokens): Promise<string> {
  return seal(JSON.stringify(t));
}

/** Access tokens last 24 h; refresh (and store the rotated refresh token) when needed. */
async function access(account: Account): Promise<string> {
  const t = JSON.parse(account.access_token) as Tokens;
  if (t.e - Date.now() > 5 * 60_000) return t.a;
  const n = await oauth({ grant_type: "refresh_token", refresh_token: t.r });
  const fresh: Tokens = { r: n.refresh_token, a: n.access_token, e: Date.now() + n.expires_in * 1000 };
  await db().from("accounts").update({
    access_token: await sealTokens(fresh),
    token_expires_at: new Date(Date.now() + n.refresh_expires_in * 1000).toISOString(),
  }).eq("id", account.id);
  return fresh.a;
}

async function api<T = any>(path: string, token: string, body?: unknown): Promise<T> {
  const res = await fetch(`https://open.tiktokapis.com${path}`, {
    method: body === undefined ? "GET" : "POST", cache: "no-store",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || (j.error?.code && j.error.code !== "ok")) {
    const code = j.error?.code as string | undefined;
    const msg = code === "spam_risk_too_many_pending_share" ? "TikTok allows at most 5 unfinished drafts per day. Post or delete some in the TikTok app."
      : j.error?.message || `TikTok ${res.status}`;
    throw new GraphError(msg, res.status, undefined, res.status >= 500 || code === "rate_limit_exceeded");
  }
  return j.data as T;
}

export async function ttProfile(token: string) {
  const d = await api<{ user: { open_id: string; display_name: string; avatar_url?: string } }>(
    "/v2/user/info/?fields=open_id,display_name,avatar_url", token);
  return d.user;
}

const MB = 1024 * 1024;

/** Step 1: upload the file; returns the publish id to poll. */
export async function ttUpload(account: Account, post: Post): Promise<string> {
  const video = post.media.find((m) => m.kind === "video");
  if (!video) throw new GraphError("TikTok needs a video.");
  const token = await access(account);
  const file = await fetch(video.url, { cache: "no-store" });
  if (!file.ok) throw new GraphError(`Couldn't read the video (${file.status}).`, undefined, undefined, true);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const size = bytes.byteLength;
  // One chunk up to 64 MB; otherwise 10 MB chunks with the remainder folded into the last one.
  const chunk = size <= 64 * MB ? size : 10 * MB;
  const count = size <= 64 * MB ? 1 : Math.floor(size / chunk);
  const init = await api<{ publish_id: string; upload_url: string }>("/v2/post/publish/inbox/video/init/", token, {
    source_info: { source: "FILE_UPLOAD", video_size: size, chunk_size: chunk, total_chunk_count: count },
  });
  for (let i = 0; i < count; i++) {
    const start = i * chunk;
    const end = i === count - 1 ? size - 1 : start + chunk - 1;
    const res = await fetch(init.upload_url, {
      method: "PUT", cache: "no-store",
      headers: { "Content-Type": file.headers.get("content-type") || "video/mp4", "Content-Range": `bytes ${start}-${end}/${size}` },
      body: bytes.slice(start, end + 1),
    });
    if (!res.ok) throw new GraphError(`TikTok upload failed (${res.status}).`, res.status, undefined, res.status >= 500);
  }
  return init.publish_id;
}

/** Step 2: "done" once TikTok has put the draft in the creator's inbox. */
export async function ttStatus(account: Account, publishId: string): Promise<"done" | "processing" | { failed: string }> {
  const token = await access(account);
  const d = await api<{ status: string; fail_reason?: string }>("/v2/post/publish/status/fetch/", token, { publish_id: publishId });
  if (d.status === "SEND_TO_USER_INBOX" || d.status === "PUBLISH_COMPLETE") return "done";
  if (d.status === "FAILED") return { failed: d.fail_reason || "unknown reason" };
  return "processing";
}
