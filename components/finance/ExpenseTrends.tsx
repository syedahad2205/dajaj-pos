"use client";

/**
 * "Expenses by month" on the Reports page.
 *   1. Compare — a line chart of the categories you pick (any of them, up to 8
 *      at once, plus "All expenses"). Each line keeps its colour while others
 *      are added or removed.
 *   2. Every category in one table, biggest first: this month so far, last
 *      month and its change, and a small trend line.
 *   3. Tap a row — that category's monthly bars and the biggest entries of the
 *      month you pick.
 * Data: GET /api/finance/reports/expense-trends (services/financeExpenseTrendsService.ts).
 * The app has the same report: mobile/src/modules/admin/finance/ExpenseTrendsScreen.tsx.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { firebaseAuthedFetch } from "@/lib/firebaseAuthFetch";
import { formatDateShort } from "@/lib/financeFormat";
import Modal from "@/components/finance/Modal";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { MAX_COMPARE, SERIES_COLORS, changePct, monthLabel, type ExpenseTrendCategory, type ExpenseTrends as Trends } from "@/shared/finance/expenseTrends";

const TOTAL_KEY = "__all__";
const TOTAL_LABEL = "All expenses";

/** Whole rupees, Indian grouping: ₹1,84,000. */
const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** Width of an element, kept up to date — charts are drawn at real size so their text stays readable. */
function useWidth<T extends HTMLElement>(fallback: number): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(260, Math.round(el.getBoundingClientRect().width)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/** ₹1.2L / ₹45k / ₹800 — short enough for axis ticks. */
function compactRupees(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 100000) return `₹${(n / 100000).toFixed(abs >= 1000000 ? 0 : 1).replace(/\.0$/, "")}L`;
  if (abs >= 1000) return `₹${(n / 1000).toFixed(abs >= 10000 ? 0 : 1).replace(/\.0$/, "")}k`;
  return `₹${Math.round(n)}`;
}

/** 0, a round step, … ≥ max — 4 or 5 gridlines. */
function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? rough;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(v);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

export default function ExpenseTrends() {
  const [months, setMonths] = useState<"6" | "12">("6");
  const [data, setData] = useState<Trends | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  // key → colour slot. Kept when other lines change, so colours follow the category.
  const [selected, setSelected] = useState<Array<{ key: string; slot: number }> | null>(null);
  const [open, setOpen] = useState<ExpenseTrendCategory | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    firebaseAuthedFetch(`/api/finance/reports/expense-trends?months=${months}`)
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) throw new Error(json?.message || "Couldn't load expense trends.");
        if (!cancelled) setData(json.trends as Trends);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [months]);

  // First load: compare the three biggest categories.
  useEffect(() => {
    if (data && selected === null) setSelected(data.categories.slice(0, 3).map((c, i) => ({ key: c.name, slot: i })));
  }, [data, selected]);

  const series = useMemo(() => {
    if (!data || !selected) return [];
    return selected
      .map(({ key, slot }) => {
        const values = key === TOTAL_KEY ? data.monthTotals : data.categories.find((c) => c.name === key)?.totals;
        return values ? { key, name: key === TOTAL_KEY ? TOTAL_LABEL : key, color: SERIES_COLORS[slot], values } : null;
      })
      .filter((s): s is { key: string; name: string; color: (typeof SERIES_COLORS)[number]; values: number[] } => s !== null);
  }, [data, selected]);

  const toggle = (key: string) =>
    setSelected((prev) => {
      const list = prev ?? [];
      if (list.some((s) => s.key === key)) return list.filter((s) => s.key !== key);
      if (list.length >= MAX_COMPARE) return list;
      const used = new Set(list.map((s) => s.slot));
      const slot = SERIES_COLORS.findIndex((_, i) => !used.has(i));
      return [...list, { key, slot }];
    });

  const n = data?.months.length ?? 0;
  const cur = n - 1;
  const prev = n - 2;
  const rows = data ? (showAll ? data.categories : data.categories.slice(0, 10)) : [];

  return (
    <section className="space-y-4 rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-black text-slate-900">Expenses by month</p>
          <p className="text-xs text-slate-500">Daily Closing lines and bank/UPI expenses, by category.</p>
        </div>
        <SegmentedControl
          className="max-w-[240px]"
          ariaLabel="How many months"
          options={[
            { value: "6", label: "6 months" },
            { value: "12", label: "12 months" },
          ]}
          value={months}
          onChange={setMonths}
        />
      </div>

      {error ? <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">{error}</p> : null}
      {loading && !data ? <p className="py-8 text-center text-sm text-slate-500">Loading…</p> : null}

      {data && data.categories.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">No expenses in these months.</p> : null}

      {data && data.categories.length > 0 ? (
        <>
          {/* ── Compare ── */}
          <div className="space-y-3 rounded-2xl border border-slate-100 p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Compare</p>
              <ComparePicker data={data} selected={selected ?? []} onToggle={toggle} onClear={() => setSelected([])} />
            </div>
            {series.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">Pick categories to compare.</p>
            ) : (
              <LineChart months={data.months} series={series} />
            )}
          </div>

          {/* ── Every category ── */}
          <div className="overflow-hidden rounded-2xl border border-slate-100">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2.5 sm:px-4">Category</th>
                  <th className="w-px whitespace-nowrap px-2 py-2.5 text-right">{monthLabel(data.months[cur])} so far</th>
                  <th className="w-px whitespace-nowrap px-2 py-2.5 text-right">{monthLabel(data.months[prev])}</th>
                  <th className="hidden w-px whitespace-nowrap px-3 py-2.5 text-center sm:table-cell sm:px-4">Trend</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const pct = prev >= 1 ? changePct(c.totals[prev], c.totals[prev - 1]) : null;
                  return (
                    <tr
                      key={c.name}
                      onClick={() => setOpen(c)}
                      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setOpen(c))}
                      tabIndex={0}
                      role="button"
                      aria-label={`${c.name} — show months`}
                      className="cursor-pointer border-t border-slate-100 outline-none hover:bg-slate-50 focus-visible:bg-sky-50"
                    >
                      <td className="px-3 py-2.5 font-semibold text-slate-900 sm:px-4">{c.name}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right font-bold text-slate-900">{rupees(c.totals[cur])}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right">
                        <span className="block text-slate-700">{rupees(c.totals[prev])}</span>
                        <ChangeBadge pct={pct} />
                      </td>
                      <td className="hidden px-3 py-2.5 sm:table-cell sm:px-4">
                        <Sparkline values={c.totals} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {data.categories.length > 10 ? (
              <button type="button" onClick={() => setShowAll((v) => !v)} className="w-full border-t border-slate-100 py-2.5 text-sm font-bold text-sky-700 hover:bg-slate-50">
                {showAll ? "Show top 10" : `Show all ${data.categories.length} categories`}
              </button>
            ) : null}
          </div>
          <p className="text-xs text-slate-400">
            Change compares {monthLabel(data.months[prev])} with {monthLabel(data.months[prev - 1] ?? data.months[prev])} — both full months. Tap a category for its months
            and biggest entries.
          </p>
        </>
      ) : null}

      {open && data ? (
        <CategoryDetail
          category={open}
          months={data.months}
          onClose={() => setOpen(null)}
          comparing={!!selected?.some((s) => s.key === open.name)}
          canCompare={(selected?.length ?? 0) < MAX_COMPARE}
          onCompare={() => toggle(open.name)}
        />
      ) : null}
    </section>
  );
}

/** ▲ 12% (spending up, red) / ▼ 8% (down, green) / – 0%. Icon + text, never colour alone. */
function ChangeBadge({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="block text-[11px] text-slate-400">—</span>;
  const up = pct > 0;
  const cls = pct === 0 ? "text-slate-500" : up ? "text-rose-600" : "text-emerald-700";
  return (
    <span className={`block text-[11px] font-bold ${cls}`}>
      {pct === 0 ? "– 0%" : `${up ? "▲" : "▼"} ${Math.abs(pct)}%`}
    </span>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const w = 96;
  const h = 26;
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => [2 + (i * (w - 4)) / Math.max(1, values.length - 1), h - 3 - (v / max) * (h - 6)] as const);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden className="mx-auto block">
      <polyline points={pts.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" stroke={SERIES_COLORS[0]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={2.5} fill={SERIES_COLORS[0]} />
    </svg>
  );
}

/** "Lines: Chicken, Vegetables +2 ▾" → a searchable checklist of every category. */
function ComparePicker({
  data,
  selected,
  onToggle,
  onClear,
}: {
  data: Trends;
  selected: Array<{ key: string; slot: number }>;
  onToggle: (key: string) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const names = selected.map((s) => (s.key === TOTAL_KEY ? TOTAL_LABEL : s.key));
  const summary = names.length === 0 ? "Choose categories" : names.length <= 2 ? names.join(", ") : `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
  const options = [{ name: TOTAL_KEY, label: TOTAL_LABEL, total: data.monthTotals.reduce((s, v) => s + v, 0) }, ...data.categories.map((c) => ({ name: c.name, label: c.name, total: c.total }))].filter(
    (o) => !q.trim() || o.label.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const full = selected.length >= MAX_COMPARE;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex max-w-[280px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm hover:bg-slate-50"
      >
        <span className="text-slate-500">Lines</span>
        <span className="truncate font-bold text-slate-900">{summary}</span>
        <span className="text-xs text-slate-500">▾</span>
      </button>
      {open ? (
        <div className="absolute left-0 z-20 mt-2 w-[min(320px,calc(100vw-48px))] sm:left-auto sm:right-0 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search categories…"
            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-sky-400"
          />
          <p className="px-2 pt-2 text-[11px] text-slate-500">{full ? `Up to ${MAX_COMPARE} lines — untick one to add another.` : `Pick up to ${MAX_COMPARE}.`}</p>
          <ul className="mt-1 max-h-72 overflow-y-auto">
            {options.map((o) => {
              const sel = selected.find((s) => s.key === o.name);
              const disabled = !sel && full;
              return (
                <li key={o.name}>
                  <label className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-sm hover:bg-slate-50 ${disabled ? "cursor-not-allowed opacity-40" : ""}`}>
                    <input type="checkbox" checked={!!sel} disabled={disabled} onChange={() => onToggle(o.name)} className="h-4 w-4 accent-slate-900" />
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: sel ? SERIES_COLORS[sel.slot] : "transparent", border: sel ? "none" : "1px solid #cbd5e1" }} />
                    <span className={`min-w-0 flex-1 truncate ${o.name === TOTAL_KEY ? "font-bold" : ""}`}>{o.label}</span>
                    <span className="text-xs text-slate-400">{compactRupees(o.total)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          {selected.length ? (
            <button type="button" onClick={onClear} className="mt-1 w-full rounded-lg py-2 text-xs font-bold text-slate-500 hover:bg-slate-50">
              Clear all
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function LineChart({ months, series }: { months: string[]; series: Array<{ key: string; name: string; color: string; values: number[] }> }) {
  const [hover, setHover] = useState<number | null>(null);
  const [boxRef, W] = useWidth<HTMLDivElement>(720);
  const H = W < 480 ? 220 : 260;
  const left = 48;
  const right = series.length <= 4 ? Math.min(110, Math.round(W * 0.24)) : 12;
  const last = months.length - 1;
  const top = 12;
  const bottom = 28;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const ticks = niceTicks(max);
  const yMax = ticks[ticks.length - 1];
  const x = (i: number) => left + (i * (W - left - right)) / Math.max(1, months.length - 1);
  const y = (v: number) => top + (H - top - bottom) * (1 - v / yMax);

  // Direct labels at the line ends (≤ 4 lines), nudged apart so they don't overlap.
  const endLabels = series.length <= 4
    ? series
        .map((s) => ({ name: s.name, y: y(s.values[s.values.length - 1]) }))
        .sort((a, b) => a.y - b.y)
        .reduce<Array<{ name: string; y: number }>>((acc, l) => [...acc, { ...l, y: acc.length ? Math.max(l.y, acc[acc.length - 1].y + 14) : l.y }], [])
    : [];

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - left) / (W - left - right)) * (months.length - 1));
    setHover(Math.min(months.length - 1, Math.max(0, i)));
  };

  return (
    <div>
      {/* Legend — always, so a line is never told apart by colour alone. */}
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1">
        {series.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5 text-xs text-slate-700">
            <span className="h-[3px] w-4 rounded-full" style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
      <div className="relative" ref={boxRef}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block touch-none" onMouseMove={onMove} onMouseLeave={() => setHover(null)} onClick={onMove} role="img" aria-label={`Monthly expenses: ${series.map((s) => s.name).join(", ")}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={W - right} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeWidth={1} />
              <text x={left - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#64748b">
                {compactRupees(t)}
              </text>
            </g>
          ))}
          {months.map((m, i) => (
            <text key={m} x={x(i)} y={H - 8} textAnchor="middle" fontSize={11} fill="#64748b">
              {monthLabel(m, i === 0 || m.endsWith("-01"))}
            </text>
          ))}
          {hover !== null ? <line x1={x(hover)} x2={x(hover)} y1={top} y2={H - bottom} stroke="#94a3b8" strokeWidth={1} strokeDasharray="3 3" /> : null}
          {series.map((s) => (
            <g key={s.key}>
              <polyline points={s.values.slice(0, last).map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {/* The current month is only partly over: dashed, so it doesn't read as a real drop. */}
              <line x1={x(last - 1)} y1={y(s.values[last - 1])} x2={x(last)} y2={y(s.values[last])} stroke={s.color} strokeWidth={2} strokeDasharray="4 4" strokeLinecap="round" />
              {s.values.map((v, i) => (
                <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 5 : 3.5} fill={s.color} stroke="#ffffff" strokeWidth={2} />
              ))}
            </g>
          ))}
          {endLabels.map((l) => (
            <text key={l.name} x={W - right + 10} y={l.y + 4} fontSize={11} fill="#334155">
              {l.name.length > 16 ? `${l.name.slice(0, 15)}…` : l.name}
            </text>
          ))}
        </svg>
        {hover !== null ? (
          <div
            className="pointer-events-none absolute top-2 z-10 min-w-[160px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg"
            style={{ left: `${(x(hover) / W) * 100}%`, transform: x(hover) > W * 0.6 ? "translateX(calc(-100% - 12px))" : "translateX(12px)" }}
          >
            <p className="mb-1 font-bold text-slate-900">
              {monthLabel(months[hover], true)}
              {hover === last ? " (so far)" : ""}
            </p>
            {[...series]
              .sort((a, b) => b.values[hover] - a.values[hover])
              .map((s) => (
                <p key={s.key} className="flex items-center justify-between gap-3 text-slate-700">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                    {s.name}
                  </span>
                  <span className="font-semibold text-slate-900">{rupees(s.values[hover])}</span>
                </p>
              ))}
          </div>
        ) : null}
      </div>
      <p className="mt-1 text-[11px] text-slate-500">Dashed: {monthLabel(months[last])} so far (month not over yet).</p>
    </div>
  );
}

function CategoryDetail({
  category,
  months,
  onClose,
  comparing,
  canCompare,
  onCompare,
}: {
  category: ExpenseTrendCategory;
  months: string[];
  onClose: () => void;
  comparing: boolean;
  canCompare: boolean;
  onCompare: () => void;
}) {
  // Default: the last full month (the current one is only partly over).
  const [pick, setPick] = useState(Math.max(0, months.length - 2));
  const [boxRef, W] = useWidth<HTMLDivElement>(560);
  const H = 220;
  const left = 48;
  const top = 18;
  const bottom = 26;
  const values = category.totals;
  const ticks = niceTicks(Math.max(1, ...values));
  const yMax = ticks[ticks.length - 1];
  const slot = (W - left - 8) / months.length;
  const barW = Math.min(44, slot - 2);
  const y = (v: number) => top + (H - top - bottom) * (1 - v / yMax);
  const full = values.slice(0, -1);
  const avg = full.length ? full.reduce((s, v) => s + v, 0) / full.length : 0;
  const entries = category.topEntries[months[pick]] ?? [];

  return (
    <Modal title={category.name} subtitle={`${rupees(category.total)} over ${months.length} months`} onClose={onClose} maxWidthClassName="max-w-2xl">
      <div className="space-y-4">
        <div ref={boxRef}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block" role="img" aria-label={`${category.name} by month`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={W - 8} y1={y(t)} y2={y(t)} stroke="#e2e8f0" />
              <text x={left - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#64748b">
                {compactRupees(t)}
              </text>
            </g>
          ))}
          {values.map((v, i) => {
            const cx = left + slot * i + slot / 2;
            const h = Math.max(0, H - bottom - y(v));
            const on = i === pick;
            return (
              <g key={months[i]} onClick={() => setPick(i)} className="cursor-pointer">
                <rect x={left + slot * i} y={top} width={slot} height={H - top - bottom} fill="transparent" />
                <path
                  d={h > 0 ? `M${cx - barW / 2},${H - bottom} V${y(v) + Math.min(4, h)} Q${cx - barW / 2},${y(v)} ${cx - barW / 2 + 4},${y(v)} H${cx + barW / 2 - 4} Q${cx + barW / 2},${y(v)} ${cx + barW / 2},${y(v) + Math.min(4, h)} V${H - bottom} Z` : ""}
                  fill={SERIES_COLORS[0]}
                  opacity={on ? 1 : 0.55}
                />
                {on || i === values.length - 1 ? (
                  <text x={cx} y={y(v) - 5} textAnchor="middle" fontSize={11} fontWeight={700} fill="#0f172a">
                    {compactRupees(v)}
                  </text>
                ) : null}
                <text x={cx} y={H - 8} textAnchor="middle" fontSize={11} fill={on ? "#0f172a" : "#64748b"} fontWeight={on ? 700 : 400}>
                  {monthLabel(months[i], i === 0 || months[i].endsWith("-01"))}
                </text>
                <title>{`${monthLabel(months[i], true)}: ${rupees(v)}`}</title>
              </g>
            );
          })}
          {avg > 0 ? (
            <g>
              <line x1={left} x2={W - 8} y1={y(avg)} y2={y(avg)} stroke="#64748b" strokeDasharray="4 4" />
              <text x={W - 10} y={y(avg) - 4} textAnchor="end" fontSize={10} fill="#475569">
                avg {compactRupees(avg)}
              </text>
            </g>
          ) : null}
        </svg>
        </div>
        <p className="text-xs text-slate-500">Dashed line: average of the full months. The last bar is this month so far. Tap a bar to see that month.</p>

        <div>
          <p className="mb-2 text-sm font-bold text-slate-900">
            Biggest in {monthLabel(months[pick], true)}
            {pick === months.length - 1 ? " (so far)" : ""} · {rupees(values[pick])}
          </p>
          {entries.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing this month.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
              {entries.map((e, i) => (
                <li key={i} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate text-slate-800">{e.label}</span>
                    <span className="text-xs text-slate-500">{formatDateShort(e.date)}</span>
                  </span>
                  <span className="whitespace-nowrap font-semibold text-slate-900">{rupees(e.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <button
          type="button"
          onClick={onCompare}
          disabled={!comparing && !canCompare}
          className="w-full rounded-2xl border border-slate-300 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
        >
          {comparing ? "Remove from the comparison chart" : canCompare ? "Add to the comparison chart" : `The chart already has ${MAX_COMPARE} lines`}
        </button>
      </div>
    </Modal>
  );
}
