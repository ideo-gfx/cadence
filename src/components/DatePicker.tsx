"use client";

import { useRouter } from "next/navigation";
import { DateField, cx } from "./ui";
import { dayStateLabel, formatDay, MIN_DATE, type DayState } from "@/lib/workday";

const dot: Record<DayState, { dot: string; text: string }> = {
  approved: { dot: "bg-success", text: "text-success" },
  submitted: { dot: "bg-secondary", text: "text-secondary" },
  returned: { dot: "bg-danger", text: "text-danger" },
  draft: { dot: "bg-warning", text: "text-warning" },
};

/**
 * The last card in the day strip. It looks like a day card and opens a calendar
 * for any older day. Once a date outside the strip is picked, the card shows it.
 */
export function CustomDayCard({
  current,
  max,
  active,
  state,
}: {
  current: string;
  max: string;
  /** The open day isn't one of the cards, so this card stands for it. */
  active: boolean;
  state?: DayState;
}) {
  const router = useRouter();
  const s = state ? dot[state] : null;
  return (
    <DateField
      aria-label="Pick a custom date"
      min={MIN_DATE}
      max={max}
      value={current}
      wrapperClassName="col-span-7 sm:col-span-1"
      onChange={(e) => {
        const date = e.target.value;
        if (/^\d{4}-\d{2}-\d{2}$/.test(date) && date >= MIN_DATE && date <= max) {
          router.push(date === max ? "/entry" : `/entry?date=${date}`);
        }
      }}
      trigger={({ ref, onClick, open }) => (
        <button
          ref={ref}
          type="button"
          onClick={onClick}
          aria-haspopup="dialog"
          aria-expanded={open}
          className={cx(
            "flex h-full min-h-12 sm:min-h-[5.5rem] w-full cursor-pointer items-center justify-center gap-2 rounded-lg border px-1 py-2 text-center outline-none transition-[color,background-color,transform] duration-100 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-focus sm:flex-col sm:gap-0",
            active ? "border-primary bg-primary-light" : cx("border-dashed border-line-interactive bg-surface hover:bg-subtle", open && "border-primary"),
          )}
        >
          {active ? (
            <>
              <span className="text-2xs font-medium uppercase tracking-wide text-brand-fg">{formatDay(current, { weekday: "short" })}</span>
              <span className="text-lg font-semibold leading-none text-brand-fg sm:mt-0.5">{formatDay(current, { day: "numeric" })}</span>
              <span className="text-2xs text-muted">{formatDay(current, { month: "short" })}</span>
              {s && state && (
                <span className={cx("flex h-4 items-center gap-1 text-2xs sm:mt-1.5", s.text)}>
                  <span aria-hidden className={cx("size-1.5 rounded-full", s.dot)} />
                  <span className="hidden sm:inline">{dayStateLabel[state]}</span>
                </span>
              )}
            </>
          ) : (
            <>
              <span className="text-2xs font-medium uppercase tracking-wide text-muted">Custom</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-6 text-fg-secondary sm:my-1.5">
                <rect x="3.5" y="5" width="17" height="15" rx="2" />
                <path d="M8 3v4M16 3v4M3.5 10h17" />
              </svg>
              <span className="text-2xs text-muted">Pick a date</span>
            </>
          )}
        </button>
      )}
    />
  );
}
