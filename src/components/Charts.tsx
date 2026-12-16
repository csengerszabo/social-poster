"use client";

import { useState } from "react";

const C = {
  series: "#257de0",
  grid: "#ececea",
  axis: "#666666",
  text: "#191919",
  // Sequential blue ramp, light -> dark (reference palette steps 100..700).
  ramp: ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"],
};
const fmt = (n: number) => new Intl.NumberFormat("en-GB", { notation: n >= 10000 ? "compact" : "standard" }).format(n);

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  return Math.ceil(v / p) * p;
}

interface Point { label: string; value: number | null }

function Tooltip({ x, y, children }: { x: number | string; y: number; children: React.ReactNode }) {
  return (
    <div style={{
      position: "absolute", left: x, top: y, transform: "translate(-50%, -110%)", pointerEvents: "none",
      background: "#fff", border: "1px solid #e4e4e0", borderRadius: 6, padding: "4px 8px", fontSize: 12,
      boxShadow: "0 2px 8px rgba(0,0,0,.08)", whiteSpace: "nowrap", color: C.text,
    }}>{children}</div>
  );
}

/** Single-series line chart with crosshair tooltip. */
export function LineChart({ points, height = 200, unit = "" }: { points: Point[]; height?: number; unit?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640, H = height, L = 44, R = 12, T = 12, B = 24;
  const vals = points.map((p) => p.value).filter((v): v is number => v != null);
  if (vals.length < 2) return <p className="muted small">Not enough data yet. It fills in after a few daily syncs.</p>;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.1; lo = Math.max(0, lo - pad); hi = hi + pad;
  const x = (i: number) => L + (i * (W - L - R)) / (points.length - 1);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  let d = "";
  points.forEach((p, i) => { if (p.value != null) d += `${d ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`; });
  const ticks = [lo, (lo + hi) / 2, hi];
  const step = Math.max(1, Math.ceil(points.length / 6));
  return (
    <div style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Line chart"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          setHover(Math.max(0, Math.min(points.length - 1, Math.round(((px - L) / (W - L - R)) * (points.length - 1)))));
        }}>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={C.grid} />
            <text x={L - 6} y={y(t) + 4} fontSize="11" textAnchor="end" fill={C.axis}>{fmt(Math.round(t))}</text>
          </g>
        ))}
        {points.map((p, i) => i % step === 0 && (
          <text key={i} x={x(i)} y={H - 6} fontSize="11" textAnchor="middle" fill={C.axis}>{p.label}</text>
        ))}
        <path d={d} fill="none" stroke={C.series} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {hover != null && points[hover].value != null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke={C.axis} strokeDasharray="3 3" />
            <circle cx={x(hover)} cy={y(points[hover].value!)} r={4.5} fill={C.series} stroke="#fff" strokeWidth={2} />
          </>
        )}
      </svg>
      {hover != null && points[hover].value != null && (
        <Tooltip x={`${(x(hover) / W) * 100}%`} y={0}>
          <strong>{fmt(points[hover].value!)}</strong>{unit} · {points[hover].label}
        </Tooltip>
      )}
    </div>
  );
}

/** Single-series column chart with per-bar tooltip. */
export function BarChart({ points, height = 200, unit = "" }: { points: Point[]; height?: number; unit?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640, H = height, L = 44, R = 12, T = 12, B = 24;
  const vals = points.map((p) => p.value ?? 0);
  if (!vals.some((v) => v > 0)) return <p className="muted small">No data yet. It fills in after the first sync.</p>;
  const hi = niceMax(Math.max(...vals));
  const bw = (W - L - R) / points.length;
  const y = (v: number) => T + (1 - v / hi) * (H - T - B);
  const step = Math.max(1, Math.ceil(points.length / 6));
  return (
    <div style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Bar chart" onMouseLeave={() => setHover(null)}>
        {[0, hi / 2, hi].map((t, i) => (
          <g key={i}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={C.grid} />
            <text x={L - 6} y={y(t) + 4} fontSize="11" textAnchor="end" fill={C.axis}>{fmt(t)}</text>
          </g>
        ))}
        {points.map((p, i) => {
          const v = p.value ?? 0;
          const x0 = L + i * bw + 1, w = Math.max(1, bw - 2), top = y(v), h = H - B - top;
          const r = Math.min(4, w / 2, h);
          return (
            <g key={i} onMouseEnter={() => setHover(i)}>
              <rect x={L + i * bw} y={T} width={bw} height={H - T - B} fill="transparent" />
              {v > 0 && (
                <path fill={hover === i ? "#1b64be" : C.series}
                  d={`M${x0},${H - B} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + w - r} Q${x0 + w},${top} ${x0 + w},${top + r} V${H - B} Z`} />
              )}
              {i % step === 0 && <text x={L + i * bw + bw / 2} y={H - 6} fontSize="11" textAnchor="middle" fill={C.axis}>{p.label}</text>}
            </g>
          );
        })}
      </svg>
      {hover != null && (
        <Tooltip x={`${((L + hover * bw + bw / 2) / W) * 100}%`} y={0}>
          <strong>{p(points[hover].value)}</strong>{unit} · {points[hover].label}
        </Tooltip>
      )}
    </div>
  );
}
const p = (v: number | null) => (v == null ? "n/a" : fmt(v));

/** 7x24 heatmap (weekday x hour), sequential blue. */
export function Heatmap({ grid, label, counts }: { grid: number[][]; label: string; counts?: number[][] }) {
  const [hover, setHover] = useState<{ d: number; h: number } | null>(null);
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const max = Math.max(1, ...grid.flat());
  const color = (v: number) => (v <= 0 ? "#f3f3f1" : C.ramp[Math.min(C.ramp.length - 1, Math.floor((v / max) * (C.ramp.length - 0.001)))]);
  const cell = 22, gap = 2, L = 34, T = 18;
  const W = L + 24 * (cell + gap), H = T + 7 * (cell + gap);
  return (
    <div style={{ position: "relative", overflowX: "auto" }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ minWidth: 560 }} role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
        {Array.from({ length: 24 }, (_, h) => h % 3 === 0 && (
          <text key={h} x={L + h * (cell + gap) + cell / 2} y={12} fontSize="10" textAnchor="middle" fill={C.axis}>{String(h).padStart(2, "0")}</text>
        ))}
        {days.map((dn, d) => (
          <g key={dn}>
            <text x={L - 6} y={T + d * (cell + gap) + cell / 2 + 4} fontSize="10" textAnchor="end" fill={C.axis}>{dn}</text>
            {grid[d].map((v, h) => (
              <rect key={h} x={L + h * (cell + gap)} y={T + d * (cell + gap)} width={cell} height={cell} rx={3}
                fill={color(v)} stroke={hover?.d === d && hover?.h === h ? C.text : "none"} strokeWidth={1.5}
                onMouseEnter={() => setHover({ d, h })} />
            ))}
          </g>
        ))}
      </svg>
      {hover && (
        <div className="small" style={{ minHeight: 20 }}>
          <strong>{days[hover.d]} {String(hover.h).padStart(2, "0")}:00</strong> · {fmt(grid[hover.d][hover.h])} {label}
          {counts ? ` (${counts[hover.d][hover.h]} post${counts[hover.d][hover.h] === 1 ? "" : "s"})` : ""}
        </div>
      )}
      {!hover && <div className="small muted" style={{ minHeight: 20 }}>Hover a square for details. Darker = higher.</div>}
    </div>
  );
}
