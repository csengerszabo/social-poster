import { db } from "./db";
import { env } from "./env";
import { zonedParts } from "./time";

export type Grid = number[][]; // [weekday 0=Mon..6][hour 0..23]

const emptyGrid = (): Grid => Array.from({ length: 7 }, () => Array(24).fill(0));

/** Average number of followers online per weekday/hour (Instagram's online_followers), in the app time zone. */
export async function onlineGrid(accountId?: string): Promise<{ grid: Grid; samples: number }> {
  let q = db().from("online_followers").select("hour_start,value").gte("hour_start", new Date(Date.now() - 60 * 86_400_000).toISOString());
  if (accountId) q = q.eq("account_id", accountId);
  const { data } = await q.limit(5000);
  const sum = emptyGrid(), cnt = emptyGrid();
  for (const r of data || []) {
    const p = zonedParts(r.hour_start, env.timezone);
    sum[p.weekday][p.hour] += r.value;
    cnt[p.weekday][p.hour] += 1;
  }
  const grid = sum.map((row, d) => row.map((v, h) => (cnt[d][h] ? Math.round(v / cnt[d][h]) : 0)));
  return { grid, samples: data?.length || 0 };
}

/** Average engagement (interactions per post) by the weekday/hour each post went out. */
export async function performanceGrid(accountId?: string): Promise<{ grid: Grid; counts: Grid; posts: number }> {
  let q = db().from("media_stats").select("posted_at,interactions,reach").not("posted_at", "is", null)
    .gte("posted_at", new Date(Date.now() - 180 * 86_400_000).toISOString());
  if (accountId) q = q.eq("account_id", accountId);
  const { data } = await q.limit(2000);
  const sum = emptyGrid(), counts = emptyGrid();
  for (const r of data || []) {
    if (r.interactions == null) continue;
    const p = zonedParts(r.posted_at, env.timezone);
    sum[p.weekday][p.hour] += r.interactions;
    counts[p.weekday][p.hour] += 1;
  }
  const grid = sum.map((row, d) => row.map((v, h) => (counts[d][h] ? Math.round(v / counts[d][h]) : 0)));
  return { grid, counts, posts: data?.length || 0 };
}

/** Top hours for a weekday: online followers first, own post performance as a fallback. */
export async function suggestHours(weekday: number, accountId?: string, n = 3): Promise<{ hour: number; score: number; source: string }[]> {
  const online = await onlineGrid(accountId);
  if (online.samples > 0) {
    return online.grid[weekday].map((score, hour) => ({ hour, score, source: "followers online" }))
      // Skip the middle of the night even if a few followers are awake.
      .filter((x) => x.hour >= 7 && x.hour <= 23)
      .sort((a, b) => b.score - a.score).slice(0, n);
  }
  const perf = await performanceGrid(accountId);
  if (perf.posts > 0) {
    return perf.grid[weekday].map((score, hour) => ({ hour, score, source: "your past posts" }))
      .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, n);
  }
  return [];
}
