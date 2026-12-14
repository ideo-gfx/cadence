import Link from "next/link";
import { Badge, Card, cx } from "@/components/ui";
import { fmtTime, hm, isLate, modeLabel, workedHours, type AttendanceSettings, type Punch } from "@/lib/punches";
import { addDays, dayOffReason, formatDay } from "@/lib/workday";

export const RANGES = { "5w": "Last 5 weeks", week: "This week", month: "This month" } as const;
export type Range = keyof typeof RANGES;

const chip = (active: boolean) =>
  cx(
    "rounded-full border px-3 py-1 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus",
    active ? "border-primary bg-primary-light text-brand-fg" : "border-line-subtle bg-surface text-fg-secondary hover:bg-subtle",
  );

/** Days per page of the history table. */
const PAGE_DAYS = 10;

/** Works out what the history table shows from the URL: range, flagged-only and page. */
export function historyView({
  today, from, q, punches, holidays, s,
}: {
  today: string;
  /** Earliest day loaded. */
  from: string;
  q: { range?: string; page?: string; flagged?: string };
  punches: Punch[];
  holidays: Map<string, string>;
  s: AttendanceSettings;
}) {
  // Range filter: the default shows everything we load (5 weeks).
  const byDate = new Map(punches.map((p) => [p.work_date, p]));
  const range: Range = q.range === "week" || q.range === "month" ? q.range : "5w";
  const flaggedOnly = q.flagged === "1";
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay() || 7; // Monday = 1
  const rangeStart = range === "week" ? addDays(today, -(dow - 1)) : range === "month" ? `${today.slice(0, 8)}01` : from;
  const isFlagged = (p?: Punch) =>
    !!p && (isLate(p, s) || (!p.check_out_at && p.work_date < today) || p.location_status !== "ok");
  // Pages are 10-day windows counting back from today (or from the end of the range).
  const span = Math.round((Date.parse(today) - Date.parse(rangeStart)) / 86400000) + 1;
  // "Flagged only" lists every flagged day in the range on one page, so the count matches the rows.
  const pageCount = flaggedOnly ? 1 : Math.max(1, Math.ceil(span / PAGE_DAYS));
  const page = Math.min(pageCount, Math.max(1, Number(q.page) || 1));
  const pageTop = flaggedOnly ? today : addDays(today, -(page - 1) * PAGE_DAYS);
  const pageBottom = flaggedOnly || addDays(pageTop, -(PAGE_DAYS - 1)) < rangeStart ? rangeStart : addDays(pageTop, -(PAGE_DAYS - 1));
  const rows: { date: string; p?: Punch; off: boolean }[] = [];
  for (let d = pageTop; d >= pageBottom; d = addDays(d, -1)) {
    const off = !!dayOffReason(d, holidays.get(d));
    const p = byDate.get(d);
    if (flaggedOnly ? isFlagged(p) : p || off) rows.push({ date: d, p, off });
  }
  const flaggedTotal = punches.filter((p) => p.work_date >= rangeStart && isFlagged(p)).length;
  const href = (over: { range?: Range; page?: number; flagged?: boolean }) => {
    const r = over.range ?? range;
    const f = over.flagged ?? flaggedOnly;
    const pg = over.page ?? 1;
    const params = new URLSearchParams();
    if (r !== "5w") params.set("range", r);
    if (f) params.set("flagged", "1");
    if (pg > 1) params.set("page", String(pg));
    const qs = params.toString();
    return `/checkin${qs ? `?${qs}` : ""}`;
  };
  return { range, flaggedOnly, flaggedTotal, page, pageCount, pageTop, pageBottom, rows, href };
}

/** Your check-in history: range chips, a flagged-only filter, and 10-day pages. */
export function History({
  range, flaggedOnly, flaggedTotal, page, pageCount, pageTop, pageBottom, rows, today, s, holidays, href,
}: {
  range: Range;
  flaggedOnly: boolean;
  flaggedTotal: number;
  page: number;
  pageCount: number;
  pageTop: string;
  pageBottom: string;
  rows: { date: string; p?: Punch; off: boolean }[];
  today: string;
  s: AttendanceSettings;
  holidays: Map<string, string>;
  href: (over: { range?: Range; page?: number; flagged?: boolean }) => string;
}) {
  return (
    <section className="mb-8">
        <h2 className="mb-3 text-md font-semibold text-fg">{RANGES[range]}</h2>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {(Object.keys(RANGES) as Range[]).map((r) => (
            <Link key={r} href={href({ range: r, page: 1 })} className={chip(range === r)} aria-current={range === r ? "true" : undefined}>
              {RANGES[r]}
            </Link>
          ))}
          <span aria-hidden className="mx-1 h-4 w-px bg-line-subtle" />
          <Link href={href({ flagged: !flaggedOnly, page: 1 })} className={chip(flaggedOnly)} aria-pressed={flaggedOnly}>
            Flagged only{flaggedTotal ? ` (${flaggedTotal})` : ""}
          </Link>
        </div>
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr><th className="p-3 font-medium">Date</th><th className="p-3 font-medium">In</th><th className="p-3 font-medium">Out</th><th className="p-3 font-medium">Hours</th><th className="p-3 font-medium">Where</th><th className="p-3 font-medium">Flags</th></tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr><td colSpan={6} className="p-3 text-muted">{flaggedOnly ? "Nothing flagged in this period." : "No check-ins yet."}</td></tr>
              )}
              {rows.map(({ date, p, off }) => !p ? (
                <tr key={date} className="border-t border-line-subtle text-muted">
                  <td className="p-3">{formatDay(date)}</td>
                  <td className="p-3" colSpan={4}>—</td>
                  <td className="p-3"><Badge>{holidays.has(date) ? `Holiday: ${holidays.get(date)}` : "Week off"}</Badge></td>
                </tr>
              ) : (
                <tr key={p.id} className="border-t border-line-subtle">
                  <td className="p-3">{formatDay(p.work_date)}</td>
                  <td className="p-3">{fmtTime(p.check_in_at)}</td>
                  <td className="p-3">{fmtTime(p.check_out_at)}</td>
                  <td className="p-3">{p.check_out_at ? hm(workedHours(p)) : "—"}</td>
                  <td className="p-3">{p.location_status === "ok" ? modeLabel[p.work_mode] : "Not shared"}</td>
                  <td className="space-x-1 p-3">
                    {off && <Badge tone="secondary">Worked on a day off</Badge>}
                    {isLate(p, s) && <Badge tone="warning">Late</Badge>}
                    {!p.check_out_at && p.work_date < today && <Badge tone="danger">Missing check-out</Badge>}
                    {p.regularised && <Badge>Regularised</Badge>}
                    {p.location_status !== "ok" && <Badge tone="warning">Location not shared</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        {pageCount > 1 && (
          <nav aria-label="History pages" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-muted">
              {formatDay(pageBottom, { day: "numeric", month: "short" })} – {formatDay(pageTop, { day: "numeric", month: "short" })}
            </span>
            <span className="flex items-center gap-1">
              {page > 1 ? <Link href={href({ page: page - 1 })} className={chip(false)}>← Newer</Link> : <span className={cx(chip(false), "opacity-40")}>← Newer</span>}
              {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
                <Link key={n} href={href({ page: n })} className={chip(n === page)} aria-current={n === page ? "page" : undefined}>{n}</Link>
              ))}
              {page < pageCount ? <Link href={href({ page: page + 1 })} className={chip(false)}>Older →</Link> : <span className={cx(chip(false), "opacity-40")}>Older →</span>}
            </span>
          </nav>
        )}
      </section>
  );
}
