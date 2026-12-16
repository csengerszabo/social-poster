import { NextResponse } from "next/server";
import { db, type Post } from "@/lib/db";
import { env } from "@/lib/env";
import { zonedToUtc } from "@/lib/time";
import { normalizeCollaborators, validateFor } from "@/lib/validate";
import { runPublisher } from "@/lib/publisher";

export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

async function load(id: string): Promise<Post | null> {
  const { data } = await db().from("posts").select("*").eq("id", id).maybeSingle();
  return (data as Post) || null;
}

export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const post = await load(id);
  if (!post) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (post.status === "published" || post.status === "processing") {
    return NextResponse.json({ error: "This post is already publishing or published." }, { status: 409 });
  }
  const body = await req.json();
  const action: "schedule" | "draft" | "now" = body.action || "schedule";
  const collaborators = normalizeCollaborators(body.collaborators ?? post.collaborators);
  const update = {
    post_type: body.postType ?? post.post_type,
    caption: body.caption ?? post.caption,
    first_comment: body.firstComment ?? post.first_comment,
    collaborators: post.network === "instagram" ? collaborators : [],
    share_to_feed: body.shareToFeed ?? post.share_to_feed,
    media: body.media ?? post.media,
    cover_url: body.coverUrl === undefined ? post.cover_url : body.coverUrl,
    scheduled_at: action === "now" ? new Date().toISOString()
      : body.scheduledLocal ? zonedToUtc(body.scheduledLocal, env.timezone).toISOString() : post.scheduled_at,
    status: action === "draft" ? "draft" : "scheduled",
    attempts: 0, error: null, container_id: null, locked_until: null,
    updated_at: new Date().toISOString(),
  };
  const errs = validateFor(post.network, { postType: update.post_type, caption: update.caption, media: update.media, collaborators });
  if (errs.length) return NextResponse.json({ error: errs.join(" ") }, { status: 400 });
  const { error } = await db().from("posts").update(update).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (action === "now") await runPublisher(40_000).catch(() => null);
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const post = await load(id);
  if (!post) return NextResponse.json({ ok: true });
  if (post.status === "processing") return NextResponse.json({ error: "This post is publishing right now." }, { status: 409 });
  await db().from("posts").delete().eq("id", id);
  return NextResponse.json({ ok: true });
}
