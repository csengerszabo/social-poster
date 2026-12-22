import Link from "next/link";
import { env } from "@/lib/env";
import { listPosts } from "@/lib/queries";
import { dayKey, utcToZonedInput, zonedParts, zonedToUtc, WEEKDAYS } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function Calendar({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const tz = env.timezone;
  const { m } = await searchParams;
  const today = dayKey(new Date(), tz);
  const month = m && /^\d{4}-\d{2}$/.test(m) ? m : today.slice(0, 7);
  const [y, mo] = month.split("-").map(Number);
  const first = zonedToUtc(`${month}-01T12:00`, tz);
  const lead = zonedParts(first, tz).weekday; // Monday-first grid
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const cells: string[] = [];
  for (let i = -lead; cells.length < Math.ceil((lead + daysInMonth) / 7) * 7; i++) {
    cells.push(dayKey(new Date(first.getTime() + i * 86_400_000), tz));
  }
  const from = zonedToUtc(`${cells[0]}T00:00`, tz).toISOString();
  const to = new Date(zonedToUtc(`${cells[cells.length - 1]}T00:00`, tz).getTime() + 86_400_000).toISOString();
  const posts = await listPosts({ from, to });
  const byDay: Record<string, typeof posts> = {};
  for (const p of posts) (byDay[dayKey(p.scheduled_at, tz)] ||= []).push(p);

  const shift = (n: number) => { const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
  const title = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, mo - 1, 1)));

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>{title}</h1>
        <div className="row">
          <Link className="btn" href={`/calendar?m=${shift(-1)}`}>‹ Prev</Link>
          <Link className="btn" href="/calendar">Today</Link>
          <Link className="btn" href={`/calendar?m=${shift(1)}`}>Next ›</Link>
        </div>
      </div>
      <div className="cal">
        {WEEKDAYS.map((w) => <div key={w} className="h">{w}</div>)}
        {cells.map((d) => (
          <div key={d} className={`d ${d.slice(0, 7) !== month ? "other" : ""} ${d === today ? "today" : ""}`}>
            <span className="n">{Number(d.slice(8))}</span>
            {(byDay[d] || []).map((p) => (
              <Link key={p.id} className="p" href={p.status === "published" && p.permalink ? p.permalink : `/posts/${p.id}`}
                title={`${p.status}: ${p.caption.slice(0, 120)}`}>
                <span className={`net ${p.network}`}>{({ instagram: "IG", facebook: "f", linkedin: "in", youtube: "YT", tiktok: "TT" } as Record<string, string>)[p.network]}</span>
                <span>{utcToZonedInput(p.scheduled_at, tz).slice(11)}</span>
                {p.status !== "scheduled" && <span className={`badge ${p.status}`} style={{ fontSize: ".6rem", padding: "0 .3rem" }}>{p.status}</span>}
                <span className="muted">{p.caption.slice(0, 40)}</span>
              </Link>
            ))}
            {d >= today && <Link className="add" href={`/compose?date=${d}`}>+ add</Link>}
          </div>
        ))}
      </div>
    </>
  );
}
