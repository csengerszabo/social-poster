import Link from "next/link";
import { BarChart, Heatmap, LineChart } from "@/components/Charts";
import { SyncButton } from "@/components/ClientButtons";
import { onlineGrid, performanceGrid } from "@/lib/besttimes";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { listAccounts } from "@/lib/queries";
import { dayKey, formatDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

const RANGES = { "7": 7, "28": 28, "90": 90 } as const;
const fmt = (n: number | null | undefined) => (n == null ? "–" : new Intl.NumberFormat("en-GB").format(n));

export default async function Analytics({ searchParams }: { searchParams: Promise<{ a?: string; r?: string }> }) {
  const sp = await searchParams;
  const accounts = await listAccounts();
  if (!accounts.length) {
    return (<><h1>Analytics</h1><div className="card"><Link href="/settings">Connect your accounts</Link> to see stats.</div></>);
  }
  const account = accounts.find((a) => a.id === sp.a) || accounts.find((a) => a.network === "instagram") || accounts[0];
  const range = RANGES[(sp.r as keyof typeof RANGES) || "28"] ?? 28;
  const tz = env.timezone;
  const since = dayKey(new Date(Date.now() - range * 86_400_000), tz);
  const prevSince = dayKey(new Date(Date.now() - 2 * range * 86_400_000), tz);

  const [{ data: daily }, { data: media }, online, perf] = await Promise.all([
    db().from("account_daily").select("*").eq("account_id", account.id).gte("day", prevSince).order("day"),
    db().from("media_stats").select("*").eq("account_id", account.id).gte("posted_at", new Date(Date.now() - range * 86_400_000).toISOString())
      .order("posted_at", { ascending: false }).limit(200),
    account.network === "instagram" ? onlineGrid(account.id) : Promise.resolve(null),
    performanceGrid(account.id),
  ]);

  const rows = daily || [];
  const cur = rows.filter((r) => r.day >= since);
  const prev = rows.filter((r) => r.day < since);
  const sum = (xs: typeof rows, k: string) => xs.reduce((s, r) => s + (r[k] ?? 0), 0);
  const followersNow = [...rows].reverse().find((r) => r.followers != null)?.followers ?? null;
  const firstInRange = cur.find((r) => r.followers != null)?.followers ?? null;
  const growth = followersNow != null && firstInRange != null ? followersNow - firstInRange : null;
  const newFollowers = cur.some((r) => r.new_followers != null) ? sum(cur, "new_followers") : growth;

  const delta = (k: string) => {
    const a = sum(cur, k), b = sum(prev, k);
    if (!b) return null;
    return Math.round(((a - b) / b) * 100);
  };
  const days: string[] = [];
  for (let i = range - 1; i >= 0; i--) days.push(dayKey(new Date(Date.now() - i * 86_400_000), tz));
  const byDay = Object.fromEntries(rows.map((r) => [r.day, r]));
  const short = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;
  const followerPts = days.map((d) => ({ label: short(d), value: byDay[d]?.followers ?? null }));
  const reachPts = days.map((d) => ({ label: short(d), value: byDay[d]?.reach ?? null }));

  const posts = media || [];
  const top = [...posts].sort((a, b) => (b.interactions ?? 0) - (a.interactions ?? 0));
  const isIg = account.network === "instagram";

  const Stat = ({ v, l, d }: { v: string; l: string; d?: number | null }) => (
    <div className="card stat">
      <div className="v">{v}</div>
      <div className="l">{l}{d != null && <span style={{ marginLeft: 6, color: d >= 0 ? "var(--good)" : "var(--bad)" }}>{d >= 0 ? "▲" : "▼"} {Math.abs(d)}%</span>}</div>
    </div>
  );

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>Analytics</h1>
        <SyncButton />
      </div>
      <div className="row" style={{ marginBottom: "1rem" }}>
        {accounts.map((a) => (
          <Link key={a.id} href={`/analytics?a=${encodeURIComponent(a.id)}&r=${range}`} className={`btn ${a.id === account.id ? "primary" : ""}`}>
            {a.network === "instagram" ? "Instagram" : "Facebook"} · {a.username ? `@${a.username}` : a.name}
          </Link>
        ))}
        <span style={{ flex: 1 }} />
        {Object.keys(RANGES).map((r) => (
          <Link key={r} href={`/analytics?a=${encodeURIComponent(account.id)}&r=${r}`} className={`btn ${Number(r) === range ? "primary" : ""}`}>{r} days</Link>
        ))}
      </div>

      <div className="grid4">
        <Stat v={fmt(followersNow)} l="Followers" />
        <Stat v={newFollowers == null ? "–" : `${newFollowers >= 0 ? "+" : ""}${fmt(newFollowers)}`} l={`New followers, ${range}d`} />
        {isIg ? <Stat v={fmt(sum(cur, "reach") || null)} l={`Accounts reached, ${range}d`} d={delta("reach")} />
          : <Stat v={fmt(posts.length)} l={`Posts, ${range}d`} />}
        {isIg ? <Stat v={fmt(sum(cur, "views") || null)} l={`Views, ${range}d`} d={delta("views")} />
          : <Stat v={fmt(posts.reduce((s, p) => s + (p.interactions ?? 0), 0))} l={`Interactions, ${range}d`} />}
      </div>

      <div className="grid2">
        <div className="card"><h2>Followers</h2><LineChart points={followerPts} /></div>
        {isIg && <div className="card"><h2>Accounts reached per day</h2><BarChart points={reachPts} /></div>}
      </div>

      <div className="card">
        <h2>Best time to post</h2>
        {online && online.samples > 0 && (
          <>
            <p className="muted small">When your Instagram followers are online (average of the last 30 days, Budapest time).</p>
            <Heatmap grid={online.grid} label="followers online" />
          </>
        )}
        {perf.posts > 0 && (
          <>
            <p className="muted small" style={{ marginTop: "1rem" }}>Average interactions per post, by when the post went out (last 6 months).</p>
            <Heatmap grid={perf.grid} counts={perf.counts} label="avg. interactions" />
          </>
        )}
        {!(online && online.samples) && !perf.posts && <p className="muted">No data yet. Press “Sync stats now”.</p>}
      </div>

      <div className="card">
        <h2>Posts in the last {range} days ({posts.length})</h2>
        {posts.length === 0 ? <p className="muted">No posts in this period.</p> : (
          <table>
            <thead>
              <tr>
                <th></th><th>Post</th>
                {isIg && <th className="num">Reach</th>}
                {isIg && <th className="num">Views</th>}
                <th className="num">Likes</th><th className="num">Comments</th>
                {isIg && <th className="num">Saves</th>}
                <th className="num">Shares</th><th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {top.map((m) => (
                <tr key={m.remote_id}>
                  <td style={{ width: 64 }}>{m.thumbnail_url ? <img src={m.thumbnail_url} alt="" className="thumb" /> : <div className="thumb" />}</td>
                  <td>
                    <div className="small"><strong>{formatDateTime(m.posted_at, tz)}</strong> <span className="muted">{m.product_type === "REELS" ? "Reel" : m.media_type === "CAROUSEL_ALBUM" ? "Carousel" : m.product_type === "STORY" ? "Story" : "Post"}</span></div>
                    <div className="small" style={{ maxWidth: 380, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {m.permalink ? <a href={m.permalink} target="_blank" rel="noreferrer">{m.caption || "(no caption)"}</a> : m.caption}
                    </div>
                  </td>
                  {isIg && <td className="num">{fmt(m.reach)}</td>}
                  {isIg && <td className="num">{fmt(m.views)}</td>}
                  <td className="num">{fmt(m.likes)}</td>
                  <td className="num">{fmt(m.comments)}</td>
                  {isIg && <td className="num">{fmt(m.saves)}</td>}
                  <td className="num">{fmt(m.shares)}</td>
                  <td className="num"><strong>{fmt(m.interactions)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
