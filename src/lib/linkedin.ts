import { env } from "./env";
import { config } from "./settings";
import type { Account, Post } from "./db";
import { GraphError, type StepResult } from "./meta";

/**
 * LinkedIn personal-profile posting via the self-serve products
 * "Sign In with LinkedIn using OpenID Connect" + "Share on LinkedIn" (scope w_member_social).
 * Member tokens last 60 days and can't be refreshed without partner access, so the account
 * has to be reconnected every ~2 months (the app warns ahead of time).
 */

export const LINKEDIN_SCOPES = ["openid", "profile", "w_member_social"];

export async function linkedinCreds() {
  const id = await config("linkedin_client_id", "LINKEDIN_CLIENT_ID");
  const secret = await config("linkedin_client_secret", "LINKEDIN_CLIENT_SECRET");
  if (!id || !secret) throw new GraphError("LinkedIn app isn't set up yet (Settings > Developer apps).");
  return { id, secret };
}

export function linkedinRedirectUri() {
  return `${env.appUrl}/api/linkedin/callback`;
}

export async function linkedinLoginUrl(state: string) {
  const { id } = await linkedinCreds();
  const qs = new URLSearchParams({
    response_type: "code", client_id: id, redirect_uri: linkedinRedirectUri(), state, scope: LINKEDIN_SCOPES.join(" "),
  });
  return `https://www.linkedin.com/oauth/v2/authorization?${qs}`;
}

export async function linkedinExchange(code: string): Promise<{ token: string; expiresAt: Date }> {
  const { id, secret } = await linkedinCreds();
  const res = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code, redirect_uri: linkedinRedirectUri(), client_id: id, client_secret: secret,
    }),
  });
  const j: any = await res.json();
  if (!res.ok) throw new GraphError(j.error_description || "LinkedIn login failed");
  return { token: j.access_token, expiresAt: new Date(Date.now() + (j.expires_in || 5_184_000) * 1000) };
}

export async function linkedinProfile(token: string): Promise<{ sub: string; name: string; picture?: string }> {
  const res = await fetch("https://api.linkedin.com/v2/userinfo", { headers: { authorization: `Bearer ${token}` } });
  const j: any = await res.json();
  if (!res.ok) throw new GraphError(j.message || "Couldn't read your LinkedIn profile");
  return { sub: j.sub, name: j.name, picture: j.picture };
}

async function li<T = any>(path: string, token: string, init: RequestInit = {}): Promise<{ data: T; headers: Headers }> {
  const res = await fetch(`https://api.linkedin.com/rest/${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      "LinkedIn-Version": env.linkedinVersion,
      "X-Restli-Protocol-Version": "2.0.0",
      "content-type": "application/json",
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const transient = res.status >= 500 || res.status === 429;
    if (res.status === 401) throw new GraphError("LinkedIn access expired. Reconnect LinkedIn.");
    throw new GraphError(data.message || `LinkedIn API ${res.status}`, res.status, undefined, transient);
  }
  return { data, headers: res.headers };
}

async function download(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new GraphError(`Couldn't read the media file (${r.status})`, undefined, undefined, true);
  return r.arrayBuffer();
}

async function uploadImage(owner: string, token: string, url: string): Promise<string> {
  const { data } = await li<{ value: { uploadUrl: string; image: string } }>("images?action=initializeUpload", token, {
    method: "POST", body: JSON.stringify({ initializeUploadRequest: { owner } }),
  });
  const bytes = await download(url);
  const put = await fetch(data.value.uploadUrl, { method: "PUT", headers: { authorization: `Bearer ${token}` }, body: bytes });
  if (!put.ok) throw new GraphError(`LinkedIn image upload failed (${put.status})`, undefined, undefined, true);
  return data.value.image;
}

async function uploadVideo(owner: string, token: string, url: string): Promise<string> {
  const bytes = await download(url);
  const { data } = await li<{ value: { video: string; uploadToken: string; uploadInstructions: { uploadUrl: string; firstByte: number; lastByte: number }[] } }>(
    "videos?action=initializeUpload", token,
    { method: "POST", body: JSON.stringify({ initializeUploadRequest: { owner, fileSizeBytes: bytes.byteLength, uploadCaptions: false, uploadThumbnail: false } }) },
  );
  const etags: string[] = [];
  for (const part of data.value.uploadInstructions) {
    const r = await fetch(part.uploadUrl, { method: "PUT", body: bytes.slice(part.firstByte, part.lastByte + 1) });
    if (!r.ok) throw new GraphError(`LinkedIn video upload failed (${r.status})`, undefined, undefined, true);
    etags.push(r.headers.get("etag") || "");
  }
  await li("videos?action=finalizeUpload", token, {
    method: "POST",
    body: JSON.stringify({ finalizeUploadRequest: { video: data.value.video, uploadToken: data.value.uploadToken || "", uploadedPartIds: etags } }),
  });
  return data.value.video;
}

export async function linkedinPublish(account: Account, post: Post): Promise<StepResult> {
  if (account.token_expires_at && new Date(account.token_expires_at) < new Date()) {
    throw new GraphError("LinkedIn access expired. Reconnect LinkedIn.");
  }
  const token = account.access_token;
  const owner = `urn:li:person:${account.remote_id}`;
  const media = post.media;
  let content: Record<string, unknown> | undefined;
  if (media.length === 1 && media[0].kind === "video") {
    content = { media: { id: await uploadVideo(owner, token, media[0].url) } };
  } else if (media.length === 1) {
    content = { media: { id: await uploadImage(owner, token, media[0].url) } };
  } else if (media.length > 1) {
    const ids: string[] = [];
    for (const m of media.filter((x) => x.kind === "image").slice(0, 20)) ids.push(await uploadImage(owner, token, m.url));
    content = { multiImage: { images: ids.map((id) => ({ id })) } };
  }
  if (!content && !post.caption.trim()) throw new GraphError("A LinkedIn post needs text or media.");

  const { headers } = await li("posts", token, {
    method: "POST",
    body: JSON.stringify({
      author: owner,
      commentary: toLittleText(post.caption),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
      ...(content ? { content } : {}),
    }),
  });
  const urn = headers.get("x-restli-id") || headers.get("x-linkedin-id") || "";
  return { state: "published", remoteId: urn, permalink: urn ? `https://www.linkedin.com/feed/update/${urn}/` : null };
}

/** LinkedIn's "little text" format treats these characters as markup: escape them, keep hashtags clickable. */
export function toLittleText(text: string): string {
  const escaped = text.replace(/[\\|{}@\[\]()<>#*_~]/g, (c) => `\\${c}`);
  return escaped.replace(/\\#((?:[\p{L}\p{N}]|\\_)+)/gu, (_m, tag: string) => `{hashtag|\\#|${tag.replace(/\\_/g, "_")}}`);
}
