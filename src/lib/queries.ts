import { db, PUBLIC_ACCOUNT_FIELDS, type Post } from "./db";

export interface AccountLite { id: string; network: "instagram" | "facebook" | "linkedin"; token_expires_at: string | null; name: string; username: string | null; picture_url: string | null; connected_at: string }

export async function listAccounts(): Promise<AccountLite[]> {
  const { data } = await db().from("accounts").select(PUBLIC_ACCOUNT_FIELDS).order("network", { ascending: false });
  return (data || []) as unknown as AccountLite[];
}

export type PostLite = Omit<Post, "container_id" | "locked_until">;

export async function listPosts(opts: { from?: string; to?: string; statuses?: string[]; limit?: number; order?: "asc" | "desc" } = {}): Promise<PostLite[]> {
  let q = db().from("posts").select("*").order("scheduled_at", { ascending: opts.order !== "desc" });
  if (opts.from) q = q.gte("scheduled_at", opts.from);
  if (opts.to) q = q.lt("scheduled_at", opts.to);
  if (opts.statuses) q = q.in("status", opts.statuses);
  const { data } = await q.limit(opts.limit ?? 500);
  return (data || []) as PostLite[];
}
