import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";

let client: SupabaseClient | null = null;

/** Server-only Supabase client using the secret key. Never import this from a client component. */
export function db(): SupabaseClient {
  if (!client) {
    client = createClient(env.supabaseUrl, env.supabaseSecretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

export type Network = "instagram" | "facebook" | "linkedin" | "youtube" | "tiktok";
export type PostType = "REELS" | "FEED" | "CAROUSEL" | "STORIES" | "TEXT";
export type PostStatus = "draft" | "scheduled" | "processing" | "published" | "failed";

export interface MediaItem { path: string; url: string; kind: "image" | "video"; }

export interface Account {
  id: string; network: Network; remote_id: string; name: string; username: string | null;
  picture_url: string | null; page_id: string | null; access_token: string; token_expires_at: string | null;
  connected_at: string; updated_at: string;
}

export interface Post {
  id: string; group_id: string; account_id: string; network: Network; post_type: PostType;
  title: string; caption: string; first_comment: string; collaborators: string[]; share_to_feed: boolean;
  media: MediaItem[]; cover_url: string | null; scheduled_at: string; status: PostStatus;
  container_id: string | null; remote_id: string | null; permalink: string | null;
  error: string | null; attempts: number; locked_until: string | null; published_at: string | null;
  created_at: string; updated_at: string;
}

/** Account fields that are safe to send to the browser (no token). */
export const PUBLIC_ACCOUNT_FIELDS = "id,network,remote_id,name,username,picture_url,connected_at,token_expires_at";

export const MEDIA_BUCKET_NAME = "media";

/** Accounts come out of the database with the token encrypted; call this before using it. */
export async function unsealAccount<T extends { access_token: string }>(a: T): Promise<T> {
  const { open } = await import("./secretbox");
  return { ...a, access_token: await open(a.access_token) };
}
