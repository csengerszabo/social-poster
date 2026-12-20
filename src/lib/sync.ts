import { db, unsealAccount, type Account } from "./db";
import { igRefresh } from "./instagram";
import { seal } from "./secretbox";
import { env } from "./env";
import { graph } from "./meta";
import { dayKey, zonedToUtc } from "./time";

/**
 * Pulls analytics from Meta into Supabase. Runs once a day (Vercel cron) and on "Sync now".
 * Every step is best-effort: a metric Meta refuses for one account shouldn't stop the rest.
 */
export async function syncAll(): Promise<string[]> {
  const { data: accounts, error } = await db().from("accounts").select("*");
  if (error) throw new Error(error.message);
  const notes: string[] = [];
  for (const raw of (accounts || []) as Account[]) {
    let a = await unsealAccount(raw);
    try {
      a = await refreshIfNeeded(a);
      if (a.network === "instagram") notes.push(...(await syncInstagram(a)));
      else if (a.network === "facebook") notes.push(...(await syncFacebook(a)));
      // LinkedIn only shares personal-post stats with approved partners, so there is nothing to sync.
    } catch (e) {
      notes.push(`${a.name}: ${e instanceof Error ? e.message : e}`);
    }
  }
  return notes;
}

const tz = () => env.timezone;
const unix = (d: Date) => Math.floor(d.getTime() / 1000);

function localMidnight(daysAgo: number): Date {
  const today = dayKey(new Date(), tz());
  const d = zonedToUtc(`${today}T00:00`, tz());
  return new Date(d.getTime() - daysAgo * 86_400_000);
}

async function attempt<T>(notes: string[], label: string, fn: () => Promise<T>): Promise<T | null> {
  try { return await fn(); } catch (e) { notes.push(`${label}: ${e instanceof Error ? e.message : e}`); return null; }
}

async function upsertDaily(accountId: string, day: string, values: Record<string, number | null>) {
  await db().from("account_daily").upsert({ account_id: accountId, day, ...values }, { onConflict: "account_id,day" });
}

// ---------------- Instagram ----------------

async function syncInstagram(a: Account): Promise<string[]> {
  const notes: string[] = [];
  const token = a.access_token;
  const ig = a.remote_id;

  // Profile + follower total (today).
  const profile = await attempt(notes, `${a.name} profile`, () =>
    graph<{ followers_count?: number; username?: string; profile_picture_url?: string }>(ig, {
      token, params: { fields: "followers_count,username,profile_picture_url" },
    }));
  if (profile) {
    await upsertDaily(a.id, dayKey(new Date(), tz()), { followers: profile.followers_count ?? null });
    await db().from("accounts").update({
      username: profile.username ?? a.username, picture_url: profile.profile_picture_url ?? a.picture_url,
      updated_at: new Date().toISOString(),
    }).eq("id", a.id);
  }

  // Daily account totals. Backfill 28 days the first time, then refresh the last 3.
  const { count } = await db().from("account_daily").select("day", { count: "exact", head: true })
    .eq("account_id", a.id).not("reach", "is", null);
  const days = (count ?? 0) < 7 ? 28 : 3;
  for (let i = 1; i <= days; i++) {
    const start = localMidnight(i);
    const end = localMidnight(i - 1);
    const res = await attempt(notes, `${a.name} daily insights`, () =>
      graph<{ data: { name: string; total_value?: { value: number } }[] }>(`${ig}/insights`, {
        token,
        params: {
          metric: "reach,views,accounts_engaged,total_interactions", period: "day", metric_type: "total_value",
          since: unix(start), until: unix(end),
        },
      }));
    if (!res) break;
    const v = Object.fromEntries(res.data.map((m) => [m.name, m.total_value?.value ?? null]));
    await upsertDaily(a.id, dayKey(start, tz()), {
      reach: v.reach ?? null, views: v.views ?? null, engaged: v.accounts_engaged ?? null,
      interactions: v.total_interactions ?? null,
    });
  }

  // New followers per day (Meta only reports this for accounts with 100+ followers).
  const fc = await attempt(notes, `${a.name} follower_count`, () =>
    graph<{ data: { values: { value: number; end_time: string }[] }[] }>(`${ig}/insights`, {
      token, params: { metric: "follower_count", period: "day", since: unix(localMidnight(29)), until: unix(localMidnight(0)) },
    }));
  for (const v of fc?.data?.[0]?.values || []) {
    const day = dayKey(new Date(new Date(v.end_time).getTime() - 86_400_000), tz());
    await upsertDaily(a.id, day, { new_followers: v.value });
  }

  // When followers are online: one value per hour, for each of the last ~30 days.
  const of = await attempt(notes, `${a.name} online_followers`, () =>
    graph<{ data: { values: { value: Record<string, number>; end_time: string }[] }[] }>(`${ig}/insights`, {
      token, params: { metric: "online_followers", period: "lifetime", since: unix(localMidnight(29)), until: unix(localMidnight(0)) },
    }));
  const rows: { account_id: string; hour_start: string; value: number }[] = [];
  for (const v of of?.data?.[0]?.values || []) {
    // end_time marks the end of a 24h window; hour keys count from its start.
    const start = new Date(v.end_time).getTime() - 86_400_000;
    for (const [h, n] of Object.entries(v.value || {})) {
      rows.push({ account_id: a.id, hour_start: new Date(start + Number(h) * 3_600_000).toISOString(), value: Number(n) });
    }
  }
  if (rows.length) await db().from("online_followers").upsert(rows, { onConflict: "account_id,hour_start" });

  // Recent media and their stats.
  const media: any[] = [];
  let next: string | undefined;
  for (let page = 0; page < 2; page++) {
    const res = await attempt(notes, `${a.name} media`, () =>
      graph<{ data: any[]; paging?: { cursors?: { after?: string }; next?: string } }>(`${ig}/media`, {
        token,
        params: {
          fields: "id,caption,media_type,media_product_type,permalink,timestamp,thumbnail_url,media_url,like_count,comments_count",
          limit: 50, after: next,
        },
      }));
    if (!res) break;
    media.push(...res.data);
    if (!res.paging?.next) break;
    next = res.paging.cursors?.after;
  }
  const cutoff = Date.now() - 120 * 86_400_000;
  for (const m of media) {
    const stats: Record<string, number | null> = {
      likes: m.like_count ?? null, comments: m.comments_count ?? null,
      reach: null, views: null, saves: null, shares: null, interactions: null,
    };
    if (new Date(m.timestamp).getTime() > cutoff && m.media_product_type !== "STORY") {
      const ins = await attempt([], "media insights", () =>
        graph<{ data: { name: string; values?: { value: number }[]; total_value?: { value: number } }[] }>(`${m.id}/insights`, {
          token, params: { metric: "reach,views,likes,comments,saved,shares,total_interactions" },
        }));
      for (const d of ins?.data || []) {
        const val = d.total_value?.value ?? d.values?.[0]?.value ?? null;
        const key = d.name === "saved" ? "saves" : d.name === "total_interactions" ? "interactions" : d.name;
        stats[key] = val;
      }
    }
    if (stats.interactions == null) {
      const parts = [stats.likes, stats.comments, stats.saves, stats.shares].filter((x): x is number => x != null);
      stats.interactions = parts.length ? parts.reduce((s, x) => s + x, 0) : null;
    }
    await db().from("media_stats").upsert({
      remote_id: m.id, account_id: a.id, network: "instagram", media_type: m.media_type,
      product_type: m.media_product_type, caption: m.caption ?? null, permalink: m.permalink ?? null,
      thumbnail_url: m.thumbnail_url || (m.media_type === "IMAGE" ? m.media_url : null) || null,
      posted_at: m.timestamp, ...stats, fetched_at: new Date().toISOString(),
    }, { onConflict: "remote_id" });
  }
  return notes;
}

// ---------------- Facebook ----------------

async function syncFacebook(a: Account): Promise<string[]> {
  const notes: string[] = [];
  const token = a.access_token;
  const page = await attempt(notes, `${a.name} page`, () =>
    graph<{ followers_count?: number; fan_count?: number; picture?: { data?: { url?: string } } }>(a.remote_id, {
      token, params: { fields: "followers_count,fan_count,picture{url}" },
    }));
  if (page) {
    await upsertDaily(a.id, dayKey(new Date(), tz()), { followers: page.followers_count ?? page.fan_count ?? null });
    if (page.picture?.data?.url) await db().from("accounts").update({ picture_url: page.picture.data.url }).eq("id", a.id);
  }

  const posts = await attempt(notes, `${a.name} posts`, () =>
    graph<{ data: any[] }>(`${a.remote_id}/published_posts`, {
      token,
      params: {
        fields: "id,message,created_time,permalink_url,full_picture,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)",
        limit: 50,
      },
    }));
  for (const p of posts?.data || []) {
    const likes = p.reactions?.summary?.total_count ?? null;
    const comments = p.comments?.summary?.total_count ?? null;
    const shares = p.shares?.count ?? 0;
    await db().from("media_stats").upsert({
      remote_id: p.id, account_id: a.id, network: "facebook", media_type: p.full_picture ? "PHOTO_OR_VIDEO" : "TEXT",
      product_type: "FEED", caption: p.message ?? null, permalink: p.permalink_url ?? null,
      thumbnail_url: p.full_picture ?? null, posted_at: p.created_time,
      likes, comments, shares, reach: null, views: null, saves: null,
      interactions: (likes ?? 0) + (comments ?? 0) + shares, fetched_at: new Date().toISOString(),
    }, { onConflict: "remote_id" });
  }
  return notes;
}

/** Instagram Login tokens last 60 days; renew them once they are a few days old so they never lapse. */
async function refreshIfNeeded(a: Account): Promise<Account> {
  if (a.network !== "instagram" || a.page_id || !a.access_token.startsWith("IG")) return a;
  const expires = a.token_expires_at ? new Date(a.token_expires_at).getTime() : 0;
  if (expires - Date.now() > 50 * 86_400_000) return a;
  const { token, expiresAt } = await igRefresh(a.access_token);
  await db().from("accounts").update({ access_token: await seal(token), token_expires_at: expiresAt.toISOString() }).eq("id", a.id);
  return { ...a, access_token: token, token_expires_at: expiresAt.toISOString() };
}
