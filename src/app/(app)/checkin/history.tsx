import Link from "next/link";
import { Badge, Card, Icon, cx } from "@/components/ui";
import { leaveTypeLabel, type LeaveType } from "@/lib/leave";
import { fmtTime, hm, isLate, lateByMinutes, modeLabel, workedHours, type AttendanceSettings, type Punch, type Regularisation } from "@/lib/punches";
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

export type LeaveSpan = { starts_on: string; ends_on: string; half_day: boolean; leave_type: LeaveType; state: "pending" | "approved" };

export type HistoryRow = {
  date: string;
  p?: Punch;
  /** Weekly off or company holiday name. */
  off: string | null;
  leave?: LeaveSpan;
  /** The latest regularisation request for this day (not counting cancelled ones). */
  reg?: Regularisation;
  /** Something to look at: late, missing check-out, no check-in, a request waiting or declined. */
  flagged: boolean;
};

/** Works out what the history table shows from the URL: range, flagged-only and page. */
export function historyView({
  today, from, q, punches, holidays, s, leaves, regs, joinedOn, lastDay,
}: {
  today: string;
  /** Earliest day loaded. */
  from: string;
  q: { range?: string; page?: string; flagged?: string };
  punches: Punch[];
  holidays: Map<string, string>;
  s: AttendanceSettings;
  leaves: LeaveSpan[];
  regs: Regularisation[];
  joinedOn?: string | null;
  lastDay?: string | null;
}) {
  const byDate = new Map(punches.map((p) => [p.work_date, p]));
  const range: Range = q.range === "week" || q.range === "month" ? q.range : "5w";
  const flaggedOnly = q.flagged === "1";
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay() || 7; // Monday = 1
  const baseStart = range === "week" ? addDays(today, -(dow - 1)) : range === "month" ? `${today.slice(0, 8)}01` : from;

  // Nothing to show before the person joined, so pages and the date label start there.
  const rangeStart = joinedOn && joinedOn > baseStart && joinedOn <= today ? joinedOn : baseStart;

  // The latest non-cancelled request per day.
  const regByDate = new Map<string, Regularisation>();
  for (const r of [...regs].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (r.state !== "cancelled") regByDate.set(r.work_date, r);
  }

  /** Every calendar day gets a row; this decides what it says and whether it needs attention. */
  const describe = (d: string): HistoryRow => {
    const p = byDate.get(d);
    const holiday = holidays.get(d);
    const reason = dayOffReason(d, holiday);
    const leave = leaves.find((l) => l.starts_on <= d && d <= l.ends_on);
    const reg = regByDate.get(d);
    let flagged = false;
    if (p) {
      flagged = isLate(p, s) || (!p.check_out_at && d < today) || p.location_status !== "ok";
    } else if (!reason && leave?.state !== "approved" && d < today && reg?.state !== "approved") {
      flagged = true; // a working day with nothing marked
    }
    if (reg && (reg.state === "pending" || reg.state === "declined")) flagged = true;
    return { date: d, p, off: reason ? (holiday ? `Holiday: ${holiday}` : "Week off") : null, leave, reg, flagged };
  };
  const inService = (d: string) => (!joinedOn || d >= joinedOn) && (!lastDay || d <= lastDay);

  const all: HistoryRow[] = [];
  for (let d = today; d >= rangeStart; d = addDays(d, -1)) if (inService(d)) all.push(describe(d));
  const flaggedTotal = all.filter((r) => r.flagged).length;

  // Pages are 10-day windows counting back from today (or from the end of the range).
  const span = Math.round((Date.parse(today) - Date.parse(rangeStart)) / 86400000) + 1;
  // "Flagged only" lists every flagged day in the range on one page, so the count matches the rows.
  const pageCount = flaggedOnly ? 1 : Math.max(1, Math.ceil(span / PAGE_DAYS));
  const page = Math.min(pageCount, Math.max(1, Number(q.page) || 1));
  const pageTop = flaggedOnly ? today : addDays(today, -(page - 1) * PAGE_DAYS);
  const pageBottom = flaggedOnly || addDays(pageTop, -(PAGE_DAYS - 1)) < rangeStart ? rangeStart : addDays(pageTop, -(PAGE_DAYS - 1));
  const rows = all.filter((r) => r.date <= pageTop && r.date >= pageBottom && (!flaggedOnly || r.flagged));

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
  range, flaggedOnly, flaggedTotal, page, pageCount, pageTop, pageBottom, rows, today, s, href,
}: {
  range: Range;
  flaggedOnly: boolean;
  flaggedTotal: number;
  page: number;
  pageCount: number;
  pageTop: string;
  pageBottom: string;
  rows: HistoryRow[];
  today: string;
  s: AttendanceSettings;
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
                <tr><td colSpan={6} className="p-3 text-muted">{flaggedOnly ? "Nothing flagged in this period." : "No days in this period."}</td></tr>
              )}
              {rows.map((r) => <HistoryLine key={r.date} r={r} today={today} s={s} />)}
            </tbody>
          </table>
        </Card>
        {pageCount > 1 && (
          <nav aria-label="History pages" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-muted">
              {formatDay(pageBottom, { day: "numeric", month: "short" })} – {formatDay(pageTop, { day: "numeric", month: "short" })}
            </span>
            <span className="flex items-center gap-1">
              {page > 1 ? <Link href={href({ page: page - 1 })} className={chip(false)}><Icon name="arrow-left" size={16} className="mr-1 inline align-[-3px]" />Newer</Link> : <span className={cx(chip(false), "opacity-40")}><Icon name="arrow-left" size={16} className="mr-1 inline align-[-3px]" />Newer</span>}
              {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
                <Link key={n} href={href({ page: n })} className={chip(n === page)} aria-current={n === page ? "page" : undefined}>{n}</Link>
              ))}
              {page < pageCount ? <Link href={href({ page: page + 1 })} className={chip(false)}>Older<Icon name="arrow-right" size={16} className="ml-1 inline align-[-3px]" /></Link> : <span className={cx(chip(false), "opacity-40")}>Older<Icon name="arrow-right" size={16} className="ml-1 inline align-[-3px]" /></span>}
            </span>
          </nav>
        )}
      </section>
  );
}

const regLabel = { pending: "Regularisation waiting for approval", approved: "Regularisation approved", declined: "Regularisation declined" } as const;
const regTone = { pending: "warning", approved: "success", declined: "danger" } as const;

/** One calendar day: the punch if there is one, otherwise what the day was (leave, holiday, week off, nothing marked). */
function HistoryLine({ r, today, s }: { r: HistoryRow; today: string; s: AttendanceSettings }) {
  const { p, reg, leave } = r;
  const regBadge = reg && reg.state !== "cancelled" && !(p && reg.state === "approved") && (
    <Badge tone={regTone[reg.state as keyof typeof regTone]} title={reg.decision_note || reg.reason}>
      {regLabel[reg.state as keyof typeof regLabel]}
    </Badge>
  );
  const declinedNote = reg?.state === "declined" && reg.decision_note ? (
    <p className="mt-1 text-xs text-muted">&ldquo;{reg.decision_note}&rdquo;</p>
  ) : null;

  if (p) {
    return (
      <tr className="border-t border-line-subtle">
        <td className="p-3">{formatDay(r.date)}</td>
        <td className="p-3">{fmtTime(p.check_in_at)}</td>
        <td className="p-3">{fmtTime(p.check_out_at)}</td>
        <td className="p-3">{p.check_out_at ? hm(workedHours(p)) : "—"}</td>
        <td className="p-3">{p.location_status === "ok" ? modeLabel[p.work_mode] : "Not shared"}{p.place && <span className="block text-xs text-muted">In: {p.place}</span>}{p.check_out_at && p.out_location_status && (
          <span className="block text-xs text-muted">Out: {p.out_location_status === "ok" ? p.out_place ?? modeLabel[p.out_work_mode ?? "unknown"] : "not shared"}</span>
        )}</td>
        <td className="p-3">
          <span className="space-x-1">
            {r.off && <Badge tone="secondary">Worked on a day off</Badge>}
            {isLate(p, s) && <Badge tone="warning">Late by {hm(lateByMinutes(p, s) / 60)}</Badge>}
            {!p.check_out_at && r.date < today && <Badge tone="danger">Missing check-out</Badge>}
            {p.regularised && <Badge>Regularised</Badge>}
            {p.location_status !== "ok" && <Badge tone="warning">Location not shared</Badge>}
            {regBadge}
          </span>
          {declinedNote}
        </td>
      </tr>
    );
  }

  const status: React.ReactNode[] = [];
  if (r.off) status.push(<Badge key="off">{r.off}</Badge>);
  if (leave)
    status.push(
      <Badge key="leave" tone={leave.state === "approved" ? "danger" : "warning"}>
        {leave.state === "approved" ? "Leave" : "Leave waiting for approval"} · {leaveTypeLabel[leave.leave_type]}
        {leave.half_day ? " (half day)" : ""}
      </Badge>,
    );
  if (regBadge) status.push(<span key="reg">{regBadge}</span>);
  if (!r.off && leave?.state !== "approved" && reg?.state !== "approved" && !(reg && reg.state === "pending")) {
    status.push(
      r.date < today ? (
        <Badge key="none" tone="danger">No check-in marked</Badge>
      ) : (
        <Badge key="none">Not checked in yet</Badge>
      ),
    );
  }
  return (
    <tr className={cx("border-t border-line-subtle", r.off || leave?.state === "approved" ? "text-muted" : "")}>
      <td className="p-3">{formatDay(r.date)}</td>
      <td className="p-3" colSpan={4}>—</td>
      <td className="p-3">
        <span className="space-x-1">{status}</span>
        {declinedNote}
      </td>
    </tr>
  );
}
