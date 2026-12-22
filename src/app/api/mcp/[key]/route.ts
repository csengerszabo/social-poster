import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { suggestHours } from "@/lib/besttimes";
import { db, MEDIA_BUCKET_NAME, PUBLIC_ACCOUNT_FIELDS, type MediaItem } from "@/lib/db";
import { env } from "@/lib/env";
import { createPosts, deletePost, updatePost } from "@/lib/posts";
import { getSetting } from "@/lib/settings";
import { syncAll } from "@/lib/sync";
import { dayKey, formatDateTime, utcToZonedInput, zonedParts, zonedToUtc } from "@/lib/time";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Claude connector (remote MCP server). The URL carries a secret key: /api/mcp/<key>.
 * Add it in claude.ai under Settings > Connectors > Add custom connector.
 */

const ok = (data: unknown) => ({ content: [{ type: "text" as const, text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }] });
const fail = (e: unknown) => ({ content: [{ type: "text" as const, text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true });

interface AccountRow { id: string; network: "instagram" | "facebook" | "linkedin"; name: string; username: string | null; token_expires_at: string | null }

async function accounts(): Promise<AccountRow[]> {
  const { data } = await db().from("accounts").select(PUBLIC_ACCOUNT_FIELDS);
  return (data || []) as unknown as AccountRow[];
}

/** Resolve "nexus instagram", "@nexus_business_community", "facebook:123" etc. to account ids. */
async function resolveAccounts(refs: string[]): Promise<string[]> {
  const all = await accounts();
  const out: string[] = [];
  for (const raw of refs) {
    const ref = raw.trim().toLowerCase().replace(/^@/, "");
    const exact = all.find((a) => a.id.toLowerCase() === ref);
    if (exact) { out.push(exact.id); continue; }
    const words = ref.split(/[\s,/]+/).filter(Boolean);
    const net = words.find((w) => ["instagram", "ig", "insta", "facebook", "fb", "linkedin", "li"].includes(w));
    const netName = net ? ({ ig: "instagram", insta: "instagram", fb: "facebook", li: "linkedin" } as Record<string, string>)[net] || net : null;
    const rest = words.filter((w) => w !== net);
    const matches = all.filter((a) =>
      (!netName || a.network === netName) &&
      rest.every((w) => `${a.name} ${a.username || ""}`.toLowerCase().includes(w)));
    if (matches.length === 1) out.push(matches[0].id);
    else if (!matches.length) throw new Error(`No connected account matches "${raw}". Use list_accounts.`);
    else throw new Error(`"${raw}" matches several accounts (${matches.map((m) => m.id).join(", ")}). Be more specific.`);
  }
  return [...new Set(out)];
}

function directDownloadUrl(url: string): string {
  const drive = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)([\w-]+)/);
  if (drive) return `https://drive.google.com/uc?export=download&confirm=t&id=${drive[1]}`;
  if (/^https:\/\/(www\.)?dropbox\.com\//.test(url)) { const u = new URL(url); u.searchParams.set("dl", "1"); return u.href; }
  return url;
}

const ownPrefix = () => `${env.supabaseUrl}/storage/v1/object/public/${MEDIA_BUCKET_NAME}/`;

/** Copies a file from any public URL into our storage, so Meta/LinkedIn can fetch it reliably. */
async function importMedia(url: string): Promise<MediaItem> {
  if (url.startsWith(ownPrefix())) {
    const path = decodeURIComponent(url.slice(ownPrefix().length));
    return { path, url, kind: /\.(mp4|mov)$/i.test(path) ? "video" : "image" };
  }
  const res = await fetch(directDownloadUrl(url), { redirect: "follow" });
  if (!res.ok) throw new Error(`Couldn't download ${url} (${res.status}). Make sure the link is public.`);
  let type = (res.headers.get("content-type") || "").split(";")[0].trim();
  if (type === "application/octet-stream" || !type) {
    type = /\.(mp4)(\?|$)/i.test(url) ? "video/mp4" : /\.(mov)(\?|$)/i.test(url) ? "video/quicktime" : /\.png(\?|$)/i.test(url) ? "image/png" : "image/jpeg";
  }
  if (!/^(image\/(jpeg|png|webp)|video\/(mp4|quicktime))$/.test(type)) {
    throw new Error(`Unsupported file type ${type} at ${url} (the link may point to a web page, not the file).`);
  }
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/quicktime": "mov" }[type]!;
  const path = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
  const body = await res.arrayBuffer();
  const { error } = await db().storage.from(MEDIA_BUCKET_NAME).upload(path, body, { contentType: type });
  if (error) throw new Error(`Storage: ${error.message}`);
  const { data } = db().storage.from(MEDIA_BUCKET_NAME).getPublicUrl(path);
  return { path, url: data.publicUrl, kind: type.startsWith("video") ? "video" : "image" };
}

const whenSchema = z.string().describe('Local Budapest time "YYYY-MM-DD HH:mm", e.g. "2026-12-20 18:00".');
const toLocal = (s: string) => s.trim().replace(" ", "T").slice(0, 16);

const handler = createMcpHandler((server) => {
  server.registerTool("list_accounts", {
    title: "List connected accounts",
    description: "Lists the social accounts posts can be scheduled to (id, network, name/username). LinkedIn tokens expire after 60 days; expires_at shows when.",
    inputSchema: z.object({}),
  }, async () => {
    try {
      const all = await accounts();
      return ok(all.map((a) => ({ id: a.id, network: a.network, name: a.name, username: a.username, expires_at: a.token_expires_at })));
    } catch (e) { return fail(e); }
  });

  server.registerTool("create_upload_url", {
    title: "Get an upload URL for a photo or video",
    description: "Returns a one-time URL to upload a local file with HTTP PUT (e.g. curl -X PUT --data-binary @file -H 'content-type: video/mp4' URL). Then pass public_url in schedule_post media. Max 50 MB on the free storage plan.",
    inputSchema: z.object({
      filename: z.string(),
      content_type: z.enum(["image/jpeg", "image/png", "image/webp", "video/mp4", "video/quicktime"]),
    }),
  }, async ({ filename, content_type }) => {
    try {
      const ext = (filename.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
      const path = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
      const { data, error } = await db().storage.from(MEDIA_BUCKET_NAME).createSignedUploadUrl(path);
      if (error || !data) throw new Error(error?.message || "Couldn't create upload URL");
      const pub = db().storage.from(MEDIA_BUCKET_NAME).getPublicUrl(path).data.publicUrl;
      return ok({ upload_url: data.signedUrl, method: "PUT", content_type, public_url: pub });
    } catch (e) { return fail(e); }
  });

  server.registerTool("import_media", {
    title: "Import a photo or video from a link",
    description: "Copies a file from a public link (Google Drive share link, Dropbox, direct URL) into storage and returns its public_url for schedule_post.",
    inputSchema: z.object({ url: z.string().url() }),
  }, async ({ url }) => {
    try { return ok(await importMedia(url)); } catch (e) { return fail(e); }
  });

  server.registerTool("schedule_post", {
    title: "Schedule a post",
    description:
      "Creates one post per account. Instagram types: REELS (1 video), FEED (1 photo), CAROUSEL (2-10 items), STORIES (1 item). " +
      "Facebook and LinkedIn get a normal photo/video/text post whatever the type. YouTube and TikTok need exactly one video (a vertical video under 3 minutes becomes a YouTube Short). " +
      "TikTok receives the video as a DRAFT in the TikTok app inbox (TikTok only lets unaudited apps post drafts): the user adds the caption and taps Post there; max 5 unfinished drafts per day. Collaborators are Instagram usernames (max 3). " +
      "Media are URLs (from create_upload_url/import_media, or any public link, which is imported automatically). " +
      "action: schedule (default), draft, or now (publish immediately).",
    inputSchema: z.object({
      accounts: z.array(z.string()).min(1).describe('Account ids from list_accounts, or descriptions like "nexus instagram".'),
      type: z.enum(["REELS", "FEED", "CAROUSEL", "STORIES", "TEXT"]).default("REELS"),
      caption: z.string().default(""),
      caption_facebook: z.string().optional(),
      caption_linkedin: z.string().optional(),
      caption_youtube: z.string().optional().describe("YouTube description (defaults to caption)."),
      title: z.string().optional().describe("YouTube video title, max 100 characters (defaults to the caption's first line)."),
      media: z.array(z.string()).default([]),
      cover_url: z.string().optional().describe("Reel cover image URL (Instagram)."),
      collaborators: z.array(z.string()).optional(),
      first_comment: z.string().optional(),
      share_to_feed: z.boolean().optional().describe("Show the Reel in the profile grid (default true)."),
      when: whenSchema.optional(),
      action: z.enum(["schedule", "draft", "now"]).default("schedule"),
    }),
  }, async (a) => {
    try {
      const accountIds = await resolveAccounts(a.accounts);
      const media: MediaItem[] = [];
      for (const u of a.media) media.push(await importMedia(u));
      const cover = a.cover_url ? (await importMedia(a.cover_url)).url : null;
      if (a.action !== "now" && !a.when) throw new Error("Give `when` (Budapest time) or use action \"now\".");
      const r = await createPosts({
        accountIds, postType: a.type, caption: a.caption,
        captions: { facebook: a.caption_facebook, linkedin: a.caption_linkedin, youtube: a.caption_youtube },
        title: a.title,
        firstComment: a.first_comment, collaborators: a.collaborators, shareToFeed: a.share_to_feed,
        media, coverUrl: cover, scheduledLocal: a.when ? toLocal(a.when) : undefined, action: a.action,
      });
      if (a.action === "now") {
        const { data } = await db().from("posts").select("id,network,status,permalink,error").in("id", r.ids);
        return ok({ result: "publish started", posts: data });
      }
      return ok({ result: a.action === "draft" ? "saved as draft" : "scheduled", when: formatDateTime(r.scheduledAt, env.timezone), post_ids: r.ids });
    } catch (e) { return fail(e); }
  });

  server.registerTool("list_posts", {
    title: "List posts",
    description: "Lists scheduled, draft, failed and published posts in a date range (Budapest time). Defaults to the next 30 days.",
    inputSchema: z.object({
      from: z.string().optional().describe('"YYYY-MM-DD"'),
      to: z.string().optional().describe('"YYYY-MM-DD" (inclusive)'),
      status: z.array(z.enum(["draft", "scheduled", "processing", "published", "failed"])).optional(),
    }),
  }, async ({ from, to, status }) => {
    try {
      const tz = env.timezone;
      const f = from ? zonedToUtc(`${from}T00:00`, tz) : new Date(Date.now() - 86_400_000);
      const t = to ? new Date(zonedToUtc(`${to}T00:00`, tz).getTime() + 86_400_000) : new Date(Date.now() + 30 * 86_400_000);
      let q = db().from("posts").select("id,account_id,network,post_type,caption,collaborators,media,scheduled_at,status,permalink,error")
        .gte("scheduled_at", f.toISOString()).lt("scheduled_at", t.toISOString()).order("scheduled_at");
      if (status?.length) q = q.in("status", status);
      const { data, error } = await q.limit(200);
      if (error) throw new Error(error.message);
      return ok((data || []).map((p) => ({
        id: p.id, account: p.account_id, type: p.post_type, when: utcToZonedInput(p.scheduled_at, tz).replace("T", " "),
        status: p.status, caption: p.caption.length > 160 ? p.caption.slice(0, 160) + "…" : p.caption,
        collaborators: p.collaborators, media: (p.media as MediaItem[]).map((m) => m.kind), link: p.permalink, error: p.error,
      })));
    } catch (e) { return fail(e); }
  });

  server.registerTool("update_post", {
    title: "Change a scheduled post",
    description: "Edits a draft, scheduled or failed post (one account). Only the fields given change. action \"schedule\" also re-queues a failed post; \"now\" publishes it immediately.",
    inputSchema: z.object({
      id: z.string(),
      caption: z.string().optional(),
      when: whenSchema.optional(),
      type: z.enum(["REELS", "FEED", "CAROUSEL", "STORIES", "TEXT"]).optional(),
      media: z.array(z.string()).optional(),
      collaborators: z.array(z.string()).optional(),
      first_comment: z.string().optional(),
      action: z.enum(["schedule", "draft", "now"]).optional(),
    }),
  }, async (a) => {
    try {
      let media: MediaItem[] | undefined;
      if (a.media) { media = []; for (const u of a.media) media.push(await importMedia(u)); }
      await updatePost(a.id, {
        caption: a.caption, scheduledLocal: a.when ? toLocal(a.when) : undefined, postType: a.type, media,
        collaborators: a.collaborators, firstComment: a.first_comment, action: a.action,
      });
      return ok("updated");
    } catch (e) { return fail(e); }
  });

  server.registerTool("delete_post", {
    title: "Delete a post",
    description: "Deletes a draft, scheduled, failed or published post from the schedule. It does NOT delete anything already live on the social network.",
    inputSchema: z.object({ id: z.string() }),
  }, async ({ id }) => {
    try { await deletePost(id); return ok("deleted"); } catch (e) { return fail(e); }
  });

  server.registerTool("best_times", {
    title: "Best times to post",
    description: "Top posting hours for a date, from when the account's Instagram followers are online (or past post performance).",
    inputSchema: z.object({ date: z.string().describe('"YYYY-MM-DD"'), account: z.string().optional() }),
  }, async ({ date, account }) => {
    try {
      const id = account ? (await resolveAccounts([account]))[0] : undefined;
      const weekday = zonedParts(zonedToUtc(`${date}T12:00`, env.timezone), env.timezone).weekday;
      const hours = await suggestHours(weekday, id, 5);
      return ok(hours.length ? hours.map((h) => ({ time: `${String(h.hour).padStart(2, "0")}:00`, score: h.score, based_on: h.source }))
        : "No data yet. Stats sync daily; try sync_stats.");
    } catch (e) { return fail(e); }
  });

  server.registerTool("get_analytics", {
    title: "Account analytics",
    description: "Followers, reach, views and the best-performing posts for an Instagram or Facebook account over the last N days.",
    inputSchema: z.object({ account: z.string(), days: z.number().int().min(1).max(90).default(28) }),
  }, async ({ account, days }) => {
    try {
      const [id] = await resolveAccounts([account]);
      const since = dayKey(new Date(Date.now() - days * 86_400_000), env.timezone);
      const [{ data: daily }, { data: media }] = await Promise.all([
        db().from("account_daily").select("*").eq("account_id", id).gte("day", since).order("day"),
        db().from("media_stats").select("*").eq("account_id", id).gte("posted_at", new Date(Date.now() - days * 86_400_000).toISOString()),
      ]);
      const rows = daily || [];
      const sum = (k: string) => rows.reduce((s, r) => s + (r[k] ?? 0), 0);
      const followers = [...rows].reverse().find((r) => r.followers != null)?.followers ?? null;
      const first = rows.find((r) => r.followers != null)?.followers ?? null;
      const posts = (media || []).sort((x, y) => (y.interactions ?? 0) - (x.interactions ?? 0));
      return ok({
        account: id, days, followers, follower_change: followers != null && first != null ? followers - first : null,
        reach: sum("reach") || null, views: sum("views") || null, posts: posts.length,
        top_posts: posts.slice(0, 5).map((p) => ({
          when: formatDateTime(p.posted_at, env.timezone), type: p.product_type || p.media_type,
          caption: (p.caption || "").slice(0, 100), reach: p.reach, views: p.views, likes: p.likes, comments: p.comments,
          saves: p.saves, shares: p.shares, total: p.interactions, link: p.permalink,
        })),
      });
    } catch (e) { return fail(e); }
  });

  server.registerTool("sync_stats", {
    title: "Refresh statistics now",
    description: "Pulls the latest stats from Instagram and Facebook (normally done every morning). Takes up to a minute.",
    inputSchema: z.object({}),
  }, async () => {
    try { const notes = await syncAll(); return ok({ done: true, skipped_metrics: notes }); } catch (e) { return fail(e); }
  });
}, { serverInfo: { name: "social-poster", version: "1.0.0" } });

async function guarded(req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  const expected = await getSetting("mcp_key");
  let diff = expected && key.length === expected.length ? 0 : 1;
  if (!diff) for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ expected!.charCodeAt(i);
  if (diff) {
    return new Response("Not found", { status: 404 });
  }
  return handler(req);
}

export { guarded as GET, guarded as POST, guarded as DELETE };
