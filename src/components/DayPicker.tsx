import Link from "next/link";
import { CustomDayCard } from "./DatePicker";
import { PendingLabel } from "./NavLink";
import { Badge, Card, cx } from "./ui";
import { dayStateLabel, formatDay, type DayState } from "@/lib/workday";

export type PickerDay = {
  date: string;
  href: string;
  state?: DayState;
  /** "Week off" or "Holiday", for days with nothing to log. */
  off?: string;
};

const stateStyle: Record<DayState, { dot: string; text: string }> = {
  approved: { dot: "bg-success", text: "text-success" },
  submitted: { dot: "bg-secondary", text: "text-secondary" },
  returned: { dot: "bg-danger", text: "text-danger" },
  draft: { dot: "bg-warning", text: "text-warning" },
};

/** Submitted and approved days can't be edited until a manager sends them back. */
const locked = (s?: DayState) => s === "submitted" || s === "approved";

const navBtn = (disabled?: boolean) =>
  cx(
    "inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-subtle bg-surface px-3 text-xs font-medium text-fg-secondary outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus",
    disabled ? "pointer-events-none opacity-40" : "hover:bg-subtle hover:text-fg",
  );

const Arrow = ({ dir }: { dir: "left" | "right" }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-3.5">
    <path d={dir === "left" ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"} />
  </svg>
);

const Lock = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-3 shrink-0">
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

/**
 * One card for choosing the day to log: a week of days you can step back and
 * forward through, a shortcut back to today, and a custom date for anything
 * older. Each day shows whether it's open, locked, sent back or an off day.
 */
export function DayPicker({
  days,
  current,
  today,
  prevHref,
  nextHref,
  todayHref,
  stateLabel,
  isEditable,
}: {
  days: PickerDay[];
  current: string;
  today: string;
  prevHref: string;
  /** null when the window already ends today. */
  nextHref: string | null;
  /** null when today is already selected and in view. */
  todayHref: string | null;
  /** What the selected day is, in words: "Draft", "Submitted" and so on. */
  stateLabel: DayState | null;
  isEditable: boolean;
}) {
  const stateOfCurrent = stateLabel;
  const first = days[0].date;
  const last = days[days.length - 1].date;
  const fmt = { day: "numeric", month: "short" } as const;
  return (
    <Card className="mb-6 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-md font-semibold text-fg">
            {formatDay(current, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            {stateLabel && <Badge tone="neutral">{dayStateLabel[stateLabel]}</Badge>}
            <span>{isEditable ? "You can edit this day." : "Locked. Ask your manager to send it back to change it."}</span>
          </p>
        </div>
        {todayHref && (
          <Link href={todayHref} className={navBtn()}>
            Back to today
          </Link>
        )}
      </div>

      <div className="mt-4 flex items-center gap-2">
        <Link href={prevHref} className={navBtn()} aria-label="Earlier days">
          <Arrow dir="left" />
          <span className="hidden sm:inline">Earlier</span>
        </Link>
        <p className="min-w-0 flex-1 text-center text-xs font-medium text-muted">
          {formatDay(first, fmt)} – {formatDay(last, { ...fmt, year: "numeric" })}
        </p>
        {nextHref ? (
          <Link href={nextHref} className={navBtn()} aria-label="Later days">
            <span className="hidden sm:inline">Later</span>
            <Arrow dir="right" />
          </Link>
        ) : (
          <span className={navBtn(true)} aria-hidden>
            <span className="hidden sm:inline">Later</span>
            <Arrow dir="right" />
          </span>
        )}
      </div>

      <nav aria-label="Choose a day" className="mt-3 grid grid-cols-7 gap-1.5 sm:grid-cols-8">
        {days.map((d) => {
          const active = d.date === current;
          const isToday = d.date === today;
          const s = d.state ? stateStyle[d.state] : null;
          return (
            <Link
              key={d.date}
              href={d.href}
              aria-current={active ? "date" : undefined}
              className={cx(
                "relative flex min-w-0 flex-col items-center rounded-lg border px-1 py-2 text-center outline-none transition-[color,background-color,transform] duration-100 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-focus",
                active ? "border-primary bg-primary-light" : "border-line-subtle bg-surface hover:bg-subtle",
                d.off && !active && "bg-inset",
              )}
            >
              <span className={cx("text-2xs font-medium uppercase sm:tracking-wide", isToday ? "text-brand-fg" : "text-muted")}>
                {isToday ? "Today" : formatDay(d.date, { weekday: "short" })}
              </span>
              <span className={cx("mt-0.5 text-lg font-semibold leading-none", active ? "text-brand-fg" : d.off ? "text-muted" : "text-fg")}>
                {formatDay(d.date, { day: "numeric" })}
              </span>
              <span className="text-2xs text-muted">{formatDay(d.date, { month: "short" })}</span>
              <span className={cx("mt-1.5 flex h-4 max-w-full items-center justify-center gap-1 overflow-hidden text-2xs", s?.text ?? "text-muted")}>
                {s ? (
                  <>
                    <span aria-hidden className={cx("size-1.5 rounded-full", s.dot)} />
                    <span className="hidden truncate sm:inline">{dayStateLabel[d.state!]}</span>
                    {locked(d.state) && <Lock />}
                  </>
                ) : d.off ? (
                  <>
                    <span className="truncate sm:hidden">Off</span>
                    <span className="hidden truncate sm:inline">{d.off}</span>
                  </>
                ) : (
                  <span aria-label="Nothing logged yet" className="size-1.5 rounded-full border border-line-interactive" />
                )}
              </span>
              {isToday && <span aria-hidden className="absolute inset-x-3 top-0 h-0.5 rounded-b-full bg-primary" />}
              <PendingLabel />
            </Link>
          );
        })}
        <CustomDayCard
          current={current}
          max={today}
          active={!days.some((d) => d.date === current)}
          state={stateOfCurrent ?? undefined}
        />
      </nav>

      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-muted">
        <span className="flex items-center gap-1.5">Custom opens the calendar for any older day.</span>
        <span className="flex items-center gap-1.5"><span aria-hidden className="size-1.5 rounded-full border border-line-interactive" />Nothing logged</span>
        <span className="flex items-center gap-1.5"><span aria-hidden className="size-1.5 rounded-full bg-warning" />Draft</span>
        <span className="flex items-center gap-1.5"><span aria-hidden className="size-1.5 rounded-full bg-danger" />Sent back</span>
        <span className="flex items-center gap-1.5"><span aria-hidden className="size-1.5 rounded-full bg-secondary" />Submitted</span>
        <span className="flex items-center gap-1.5"><span aria-hidden className="size-1.5 rounded-full bg-success" />Approved</span>
        <span className="flex items-center gap-1.5"><Lock />Locked</span>
      </p>
    </Card>
  );
}
