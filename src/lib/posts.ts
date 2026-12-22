import { db, type Account, type MediaItem, type Network, type Post, type PostType } from "./db";
import { env } from "./env";
import { runPublisher } from "./publisher";
import { zonedToUtc } from "./time";
import { normalizeCollaborators, validateFor } from "./validate";

/** Shared create/update logic for the web UI and the Claude connector. */

export interface CreateInput {
  accountIds: string[];
  postType: PostType;
  caption: string;
  /** YouTube video title (defaults to the caption's first line). */
  title?: string;
  /** Optional per-network caption overrides. */
  captions?: Partial<Record<Network, string>>;
  firstComment?: string;
  collaborators?: string[];
  shareToFeed?: boolean;
  media: MediaItem[];
  coverUrl?: string | null;
  /** "YYYY-MM-DDTHH:mm" in the app time zone. Ignored for action "now". */
  scheduledLocal?: string;
  action: "schedule" | "draft" | "now";
}

export class InputError extends Error {}

/** The post type each network actually receives for a requested type. */
export function typeFor(network: Network, requested: PostType, hasMedia: boolean): PostType {
  if (network === "instagram") return requested;
  if (network === "youtube" || network === "tiktok") return "REELS";
  return hasMedia ? "FEED" : "TEXT";
}

export async function createPosts(input: CreateInput): Promise<{ ids: string[]; groupId: string; scheduledAt: string }> {
  if (!input.accountIds?.length) throw new InputError("Pick at least one account.");
  const { data: accounts } = await db().from("accounts").select("id,network,token_expires_at").in("id", input.accountIds);
  const found = (accounts || []) as Pick<Account, "id" | "network" | "token_expires_at">[];
  const missing = input.accountIds.filter((id) => !found.some((a) => a.id === id));
  if (missing.length) throw new InputError(`Not connected: ${missing.join(", ")}`);

  const collaborators = normalizeCollaborators(input.collaborators);
  let scheduledAt: Date;
  if (input.action === "now") scheduledAt = new Date();
  else {
    if (!input.scheduledLocal) throw new InputError("Give a date and time.");
    scheduledAt = zonedToUtc(input.scheduledLocal, env.timezone);
    if (input.action === "schedule" && scheduledAt.getTime() < Date.now() - 60_000) throw new InputError("That time is in the past.");
  }

  const errors: string[] = [];
  const label = (n: Network) => ({ instagram: "Instagram", facebook: "Facebook", linkedin: "LinkedIn", youtube: "YouTube", tiktok: "TikTok" })[n];
  for (const a of found) {
    const caption = input.captions?.[a.network]?.trim() ? input.captions[a.network]! : input.caption;
    const errs = validateFor(a.network, { postType: typeFor(a.network, input.postType, input.media.length > 0), caption, media: input.media, collaborators });
    errors.push(...errs.map((e) => (found.length > 1 ? `${label(a.network)}: ${e}` : e)));
    if (a.token_expires_at && new Date(a.token_expires_at) < scheduledAt) {
      errors.push(`${label(a.network)} access expires before that time. Reconnect it first.`);
    }
  }
  if (errors.length) throw new InputError([...new Set(errors)].join(" "));

  const groupId = crypto.randomUUID();
  const rows = found.map((a) => ({
    group_id: groupId,
    account_id: a.id,
    network: a.network,
    post_type: typeFor(a.network, input.postType, input.media.length > 0),
    title: a.network === "youtube" ? (input.title || "").trim().slice(0, 100) : "",
    caption: input.captions?.[a.network]?.trim() ? input.captions[a.network]! : input.caption,
    first_comment: ["instagram", "facebook"].includes(a.network) ? input.firstComment || "" : "",
    collaborators: a.network === "instagram" ? collaborators : [],
    share_to_feed: input.shareToFeed ?? true,
    media: input.media,
    cover_url: input.coverUrl || null,
    scheduled_at: scheduledAt.toISOString(),
    status: input.action === "draft" ? "draft" : "scheduled",
  }));
  const { data, error } = await db().from("posts").insert(rows).select("id");
  if (error) throw new Error(error.message);
  if (input.action === "now") await runPublisher(40_000).catch(() => null);
  return { ids: (data || []).map((d) => d.id), groupId, scheduledAt: scheduledAt.toISOString() };
}

export interface UpdateInput {
  postType?: PostType; caption?: string; firstComment?: string; collaborators?: string[]; shareToFeed?: boolean;
  media?: MediaItem[]; coverUrl?: string | null; scheduledLocal?: string; action?: "schedule" | "draft" | "now";
}

export async function updatePost(id: string, body: UpdateInput): Promise<void> {
  const { data } = await db().from("posts").select("*").eq("id", id).maybeSingle();
  const post = data as Post | null;
  if (!post) throw new InputError("Post not found.");
  if (post.status === "published" || post.status === "processing") throw new InputError("This post is already publishing or published.");
  const action = body.action || (post.status === "draft" ? "draft" : "schedule");
  const collaborators = normalizeCollaborators(body.collaborators ?? post.collaborators);
  const media = body.media ?? post.media;
  const update = {
    post_type: body.postType ? typeFor(post.network, body.postType, media.length > 0) : post.post_type,
    caption: body.caption ?? post.caption,
    first_comment: body.firstComment ?? post.first_comment,
    collaborators: post.network === "instagram" ? collaborators : [],
    share_to_feed: body.shareToFeed ?? post.share_to_feed,
    media,
    cover_url: body.coverUrl === undefined ? post.cover_url : body.coverUrl,
    scheduled_at: action === "now" ? new Date().toISOString()
      : body.scheduledLocal ? zonedToUtc(body.scheduledLocal, env.timezone).toISOString() : post.scheduled_at,
    status: action === "draft" ? "draft" : "scheduled",
    attempts: 0, error: null, container_id: null, locked_until: null,
    updated_at: new Date().toISOString(),
  };
  const errs = validateFor(post.network, { postType: update.post_type, caption: update.caption, media: update.media, collaborators });
  if (errs.length) throw new InputError(errs.join(" "));
  const { error } = await db().from("posts").update(update).eq("id", id);
  if (error) throw new Error(error.message);
  if (action === "now") await runPublisher(40_000).catch(() => null);
}

export async function deletePost(id: string): Promise<void> {
  const { data } = await db().from("posts").select("status").eq("id", id).maybeSingle();
  if (!data) return;
  if (data.status === "processing") throw new InputError("This post is publishing right now.");
  await db().from("posts").delete().eq("id", id);
}
