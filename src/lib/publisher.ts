import { db, MEDIA_BUCKET_NAME, unsealAccount, type Account, type Post } from "./db";
import { GraphError, fbPublish, igContainerStatus, igCreateContainer, igPublish } from "./meta";
import { linkedinPublish } from "./linkedin";
import { ytPublish } from "./youtube";
import { ttStatus, ttUpload } from "./tiktok";

const MAX_ATTEMPTS = 3;
const LOCK_MS = 8 * 60_000; // longer than the longest run (video uploads to YouTube/TikTok)
const CONTAINER_TIMEOUT_MS = 30 * 60_000;

export interface RunReport { started: number; published: number; failed: number; waiting: number; notes: string[] }

/**
 * Called every minute by the scheduler. Each post moves through:
 * scheduled -> (Instagram: processing) -> published | failed.
 * Instagram videos are processed by Meta asynchronously, so we create the container on one run
 * and publish it on a later run once Meta reports FINISHED. That keeps every run short.
 */
export async function runPublisher(budgetMs = 45_000): Promise<RunReport> {
  const t0 = Date.now();
  const report: RunReport = { started: 0, published: 0, failed: 0, waiting: 0, notes: [] };
  const now = new Date().toISOString();

  const { data: due, error } = await db()
    .from("posts")
    .select("*")
    .in("status", ["scheduled", "processing"])
    .lte("scheduled_at", now)
    .or(`locked_until.is.null,locked_until.lt.${now}`)
    .order("scheduled_at")
    .limit(10);
  if (error) throw new Error(error.message);

  for (const post of (due || []) as Post[]) {
    if (Date.now() - t0 > budgetMs) break;
    // Claim the post so overlapping runs don't double-publish.
    const lockUntil = new Date(Date.now() + LOCK_MS).toISOString();
    const { data: claimed } = await db()
      .from("posts")
      .update({ locked_until: lockUntil })
      .eq("id", post.id)
      .eq("status", post.status)
      .or(`locked_until.is.null,locked_until.lt.${now}`)
      .select("id");
    if (!claimed?.length) continue;

    try {
      await step(post, report);
    } catch (e) {
      await handleError(post, e, report);
    }
  }
  return report;
}

async function getAccount(id: string): Promise<Account> {
  const { data, error } = await db().from("accounts").select("*").eq("id", id).single();
  if (error || !data) throw new GraphError("The account for this post is no longer connected.");
  return unsealAccount(data as Account);
}

async function step(post: Post, report: RunReport) {
  const account = await getAccount(post.account_id);

  if (post.network === "facebook" || post.network === "linkedin" || post.network === "youtube") {
    report.started++;
    const r = post.network === "facebook" ? await fbPublish(account, post)
      : post.network === "linkedin" ? await linkedinPublish(account, post) : await ytPublish(account, post);
    if (r.state === "published") await markPublished(post, r.remoteId, r.permalink, report);
    return;
  }

  if (post.network === "tiktok") {
    // Upload on the first run, then wait until TikTok has put the draft in the inbox.
    if (post.status === "scheduled" || !post.container_id) {
      report.started++;
      const publishId = await ttUpload(account, post);
      await db().from("posts").update({
        status: "processing", container_id: publishId, locked_until: null, updated_at: new Date().toISOString(),
      }).eq("id", post.id);
      report.waiting++;
      return;
    }
    const s = await ttStatus(account, post.container_id);
    if (s === "done") await markPublished(post, post.container_id, null, report);
    else if (typeof s === "object") throw new GraphError(`TikTok rejected the video: ${s.failed}`);
    else if (Date.now() - new Date(post.updated_at).getTime() > CONTAINER_TIMEOUT_MS) throw new GraphError("TikTok took more than 30 minutes to process the video.");
    else { await db().from("posts").update({ locked_until: null }).eq("id", post.id); report.waiting++; }
    return;
  }

  // Instagram
  if (post.status === "scheduled" || !post.container_id) {
    report.started++;
    const containerId = await igCreateContainer(account, post);
    // Images are usually ready immediately; try to publish right away.
    const s = await igContainerStatus(containerId, account.access_token);
    if (s.code === "FINISHED") {
      const r = await igPublish(account, post, containerId);
      if (r.state === "published") await markPublished(post, r.remoteId, r.permalink, report);
      return;
    }
    await db().from("posts").update({
      status: "processing", container_id: containerId, locked_until: null, updated_at: new Date().toISOString(),
    }).eq("id", post.id);
    report.waiting++;
    return;
  }

  const s = await igContainerStatus(post.container_id, account.access_token);
  if (s.code === "FINISHED") {
    const r = await igPublish(account, post, post.container_id);
    if (r.state === "published") await markPublished(post, r.remoteId, r.permalink, report);
  } else if (s.code === "ERROR" || s.code === "EXPIRED") {
    throw new GraphError(`Instagram couldn't process the media: ${s.message || s.code}`);
  } else if (Date.now() - new Date(post.updated_at).getTime() > CONTAINER_TIMEOUT_MS) {
    throw new GraphError("Instagram took more than 30 minutes to process the video.");
  } else {
    await db().from("posts").update({ locked_until: null }).eq("id", post.id);
    report.waiting++;
  }
}

async function markPublished(post: Post, remoteId: string, permalink: string | null, report: RunReport) {
  const nowIso = new Date().toISOString();
  await db().from("posts").update({
    status: "published", remote_id: remoteId, permalink, error: null, locked_until: null,
    published_at: nowIso, updated_at: nowIso,
  }).eq("id", post.id);
  report.published++;
  await cleanupMedia(post);
}

async function handleError(post: Post, e: unknown, report: RunReport) {
  const err = e instanceof GraphError ? e : new GraphError(e instanceof Error ? e.message : String(e), undefined, undefined, true);
  const attempts = post.attempts + 1;
  const retry = err.transient && attempts < MAX_ATTEMPTS;
  await db().from("posts").update({
    status: retry ? "scheduled" : "failed",
    container_id: retry ? post.container_id : null,
    attempts,
    error: err.message,
    // Back off 2, then 4 minutes before retrying.
    locked_until: retry ? new Date(Date.now() + attempts * 2 * 60_000).toISOString() : null,
    updated_at: new Date().toISOString(),
  }).eq("id", post.id);
  if (retry) report.notes.push(`Retrying ${post.id}: ${err.message}`);
  else { report.failed++; report.notes.push(`Failed ${post.id}: ${err.message}`); }
}

/** Delete uploaded files once no unpublished post still needs them (keeps storage within the free tier). */
async function cleanupMedia(post: Post) {
  const paths = [...post.media.map((m) => m.path), ...(post.cover_url ? [coverPath(post.cover_url)] : [])].filter(Boolean) as string[];
  if (!paths.length) return;
  const { data: siblings } = await db()
    .from("posts")
    .select("media,cover_url")
    .eq("group_id", post.group_id)
    .neq("id", post.id)
    .in("status", ["draft", "scheduled", "processing", "failed"]);
  const stillNeeded = new Set<string>();
  for (const s of siblings || []) {
    for (const m of (s.media || []) as { path: string }[]) stillNeeded.add(m.path);
    if (s.cover_url) stillNeeded.add(coverPath(s.cover_url) || "");
  }
  const removable = paths.filter((p) => !stillNeeded.has(p));
  if (removable.length) await db().storage.from(MEDIA_BUCKET_NAME).remove(removable);
}

function coverPath(url: string): string | null {
  const marker = `/object/public/${MEDIA_BUCKET_NAME}/`;
  const i = url.indexOf(marker);
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length));
}
