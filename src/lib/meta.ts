import { env } from "./env";
import { config } from "./settings";
import type { Account, Post } from "./db";

/** Thin wrapper around the Meta Graph API. */

export class GraphError extends Error {
  constructor(message: string, public code?: number, public subcode?: number, public transient = false) {
    super(message);
  }
}

type Params = Record<string, string | number | boolean | string[] | undefined | null>;

function encode(params: Params): URLSearchParams {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    qs.set(k, Array.isArray(v) ? JSON.stringify(v) : String(v));
  }
  return qs;
}

export async function graph<T = any>(
  path: string,
  opts: { method?: "GET" | "POST" | "DELETE"; params?: Params; token?: string; host?: string } = {},
): Promise<T> {
  // Tokens from Instagram Login ("IG…") only work on graph.instagram.com.
  const { method = "GET", params = {}, token, host = token?.startsWith("IG") ? "graph.instagram.com" : "graph.facebook.com" } = opts;
  const all = encode({ ...params, access_token: token });
  const url = `https://${host}/${env.graphVersion}/${path.replace(/^\//, "")}`;
  const res = method === "GET"
    ? await fetch(`${url}?${all}`, { cache: "no-store" })
    : await fetch(url, { method, body: all, cache: "no-store" });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const e = json.error || {};
    const msg = e.error_user_msg || e.message || `Graph API ${res.status}`;
    // 1, 2, 4, 17, 32, 341, 613 and 5xx are worth retrying.
    const transient = res.status >= 500 || [1, 2, 4, 17, 32, 341, 613].includes(e.code) || e.is_transient === true;
    throw new GraphError(msg, e.code, e.error_subcode, transient);
  }
  return json as T;
}

// ---------- OAuth ----------

export const META_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "pages_manage_engagement",
  "read_insights",
  "business_management",
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_insights",
  "instagram_manage_comments",
];

export function redirectUri(): string {
  return `${env.appUrl}/api/meta/callback`;
}

export async function metaCreds() {
  const id = await config("meta_app_id", "META_APP_ID");
  const secret = await config("meta_app_secret", "META_APP_SECRET");
  const configId = await config("meta_config_id", "META_LOGIN_CONFIG_ID");
  if (!id || !secret) throw new GraphError("Meta app isn't set up yet (Settings > Developer apps).");
  return { id, secret, configId };
}

export async function loginUrl(state: string): Promise<string> {
  const c = await metaCreds();
  const qs = new URLSearchParams({
    client_id: c.id,
    redirect_uri: redirectUri(),
    state,
    response_type: "code",
  });
  if (c.configId) qs.set("config_id", c.configId);
  else qs.set("scope", META_SCOPES.join(","));
  return `https://www.facebook.com/${env.graphVersion}/dialog/oauth?${qs}`;
}

export async function exchangeCode(code: string): Promise<string> {
  const c = await metaCreds();
  const short = await graph<{ access_token: string }>("oauth/access_token", {
    params: { client_id: c.id, client_secret: c.secret, redirect_uri: redirectUri(), code },
  });
  const long = await graph<{ access_token: string }>("oauth/access_token", {
    params: {
      grant_type: "fb_exchange_token", client_id: c.id, client_secret: c.secret,
      fb_exchange_token: short.access_token,
    },
  });
  return long.access_token;
}

interface PageInfo {
  id: string; name: string; access_token: string;
  picture?: { data?: { url?: string } };
  instagram_business_account?: { id: string; username?: string; name?: string; profile_picture_url?: string };
}

/** Pages (and their linked Instagram accounts) the user granted. Page tokens from a long-lived user token don't expire. */
export async function listPages(userToken: string): Promise<PageInfo[]> {
  const out: PageInfo[] = [];
  let after: string | undefined;
  for (let i = 0; i < 10; i++) {
    const res = await graph<{ data: PageInfo[]; paging?: { cursors?: { after?: string }; next?: string } }>("me/accounts", {
      token: userToken,
      params: {
        fields: "id,name,access_token,picture{url},instagram_business_account{id,username,name,profile_picture_url}",
        limit: 100, after,
      },
    });
    out.push(...res.data);
    if (!res.paging?.next) break;
    after = res.paging.cursors?.after;
  }
  return out;
}

// ---------- Publishing ----------

export type StepResult =
  | { state: "processing"; containerId: string }
  | { state: "published"; remoteId: string; permalink: string | null };

/** Instagram, step 1: create the media container (or carousel parent). */
export async function igCreateContainer(account: Account, post: Post): Promise<string> {
  const ig = account.remote_id;
  const token = account.access_token;
  const collaborators = post.collaborators.filter(Boolean).slice(0, 3);
  const media = post.media;
  if (!media.length) throw new GraphError("Instagram posts need at least one photo or video.");

  if (post.post_type === "CAROUSEL") {
    if (media.length < 2) throw new GraphError("A carousel needs 2 to 10 items.");
    const children: string[] = [];
    for (const m of media.slice(0, 10)) {
      const c = await graph<{ id: string }>(`${ig}/media`, {
        method: "POST", token,
        params: m.kind === "video"
          ? { media_type: "VIDEO", video_url: m.url, is_carousel_item: true }
          : { image_url: m.url, is_carousel_item: true },
      });
      children.push(c.id);
    }
    // Video children must finish processing before the parent can be created.
    await waitForContainers(children, token, 40_000);
    const parent = await graph<{ id: string }>(`${ig}/media`, {
      method: "POST", token,
      params: {
        media_type: "CAROUSEL", children: children.join(","), caption: post.caption,
        collaborators: collaborators.length ? collaborators : undefined,
      },
    });
    return parent.id;
  }

  const m = media[0];
  if (post.post_type === "STORIES") {
    const c = await graph<{ id: string }>(`${ig}/media`, {
      method: "POST", token,
      params: m.kind === "video"
        ? { media_type: "STORIES", video_url: m.url }
        : { media_type: "STORIES", image_url: m.url },
    });
    return c.id;
  }

  if (m.kind === "video" || post.post_type === "REELS") {
    if (m.kind !== "video") throw new GraphError("A Reel needs a video file.");
    const c = await graph<{ id: string }>(`${ig}/media`, {
      method: "POST", token,
      params: {
        media_type: "REELS", video_url: m.url, caption: post.caption, share_to_feed: post.share_to_feed,
        cover_url: post.cover_url || undefined,
        collaborators: collaborators.length ? collaborators : undefined,
      },
    });
    return c.id;
  }

  const c = await graph<{ id: string }>(`${ig}/media`, {
    method: "POST", token,
    params: { image_url: m.url, caption: post.caption, collaborators: collaborators.length ? collaborators : undefined },
  });
  return c.id;
}

async function waitForContainers(ids: string[], token: string, budgetMs: number) {
  const deadline = Date.now() + budgetMs;
  for (const id of ids) {
    for (;;) {
      const s = await igContainerStatus(id, token);
      if (s.code === "FINISHED") break;
      if (s.code === "ERROR" || s.code === "EXPIRED") throw new GraphError(`Carousel item failed: ${s.message}`);
      if (Date.now() > deadline) throw new GraphError("Carousel videos are still processing.", undefined, undefined, true);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

export async function igContainerStatus(containerId: string, token: string): Promise<{ code: string; message: string }> {
  const s = await graph<{ status_code?: string; status?: string }>(containerId, {
    token, params: { fields: "status_code,status" },
  });
  return { code: s.status_code || "IN_PROGRESS", message: s.status || "" };
}

/** Instagram, step 2: publish a FINISHED container, then add the first comment. */
export async function igPublish(account: Account, post: Post, containerId: string): Promise<StepResult> {
  const token = account.access_token;
  const res = await graph<{ id: string }>(`${account.remote_id}/media_publish`, {
    method: "POST", token, params: { creation_id: containerId },
  });
  let permalink: string | null = null;
  try {
    const m = await graph<{ permalink?: string }>(res.id, { token, params: { fields: "permalink" } });
    permalink = m.permalink || null;
  } catch { /* not critical */ }
  if (post.first_comment.trim() && post.post_type !== "STORIES") {
    try {
      await graph(`${res.id}/comments`, { method: "POST", token, params: { message: post.first_comment } });
    } catch { /* the post itself is live; don't fail it over the comment */ }
  }
  return { state: "published", remoteId: res.id, permalink };
}

/** Facebook Page publishing (single request, no processing step). */
export async function fbPublish(account: Account, post: Post): Promise<StepResult> {
  const page = account.remote_id;
  const token = account.access_token;
  const media = post.media;
  let postId: string;

  if (!media.length || post.post_type === "TEXT") {
    if (!post.caption.trim()) throw new GraphError("A text post needs some text.");
    const r = await graph<{ id: string }>(`${page}/feed`, { method: "POST", token, params: { message: post.caption } });
    postId = r.id;
  } else if (media[0].kind === "video") {
    const r = await graph<{ id: string }>(`${page}/videos`, {
      method: "POST", token, host: "graph-video.facebook.com",
      params: { file_url: media[0].url, description: post.caption },
    });
    postId = r.id;
  } else if (media.length === 1) {
    const r = await graph<{ id: string; post_id?: string }>(`${page}/photos`, {
      method: "POST", token, params: { url: media[0].url, caption: post.caption },
    });
    postId = r.post_id || r.id;
  } else {
    const ids: string[] = [];
    for (const m of media.filter((x) => x.kind === "image").slice(0, 10)) {
      const r = await graph<{ id: string }>(`${page}/photos`, {
        method: "POST", token, params: { url: m.url, published: false },
      });
      ids.push(r.id);
    }
    const params: Params = { message: post.caption };
    ids.forEach((id, i) => { params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
    const r = await graph<{ id: string }>(`${page}/feed`, { method: "POST", token, params });
    postId = r.id;
  }

  let permalink: string | null = null;
  try {
    const p = await graph<{ permalink_url?: string }>(postId, { token, params: { fields: "permalink_url" } });
    permalink = p.permalink_url || null;
  } catch { /* videos return a video id; permalink lookup may fail */ }
  if (post.first_comment.trim()) {
    try {
      await graph(`${postId}/comments`, { method: "POST", token, params: { message: post.first_comment } });
    } catch { /* not critical */ }
  }
  return { state: "published", remoteId: postId, permalink };
}
