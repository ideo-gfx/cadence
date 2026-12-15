"use client";

import { useEffect, useRef, useState } from "react";
import { addDays, formatDay, teamToday } from "@/lib/workday";
import { Chevron, controlClass } from "./Field";
import { Popover } from "./Popover";
import { cx } from "./cx";

type NativeProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "className">;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parse = (s: string) => ({ y: Number(s.slice(0, 4)), m: Number(s.slice(5, 7)) - 1, d: Number(s.slice(8, 10)) });
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
/** 0 = Monday. */
const weekday = (y: number, m: number, d: number) => (new Date(Date.UTC(y, m, d)).getUTCDay() + 6) % 7;

const Arrow = ({ dir }: { dir: "left" | "right" }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-4">
    <path d={dir === "left" ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"} />
  </svg>
);

const navBtn = "grid size-8 place-items-center rounded-lg text-fg-secondary outline-none hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-30 disabled:hover:bg-transparent";
const footBtn = "rounded-lg px-2.5 py-1 text-xs font-medium text-brand-fg outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-40";

/**
 * Meld date picker. Same props as <input type="date"> (name, value or
 * defaultValue, min, max, required, disabled, onChange), with a calendar
 * instead of the browser's. A hidden native date input stays in the form, so
 * values, required checks and onChange work as before.
 */
export type DateTrigger = (t: {
  ref: React.RefObject<HTMLButtonElement | null>;
  onClick: () => void;
  open: boolean;
  value: string;
}) => React.ReactNode;

export function DateField({
  placeholder = "Select a date",
  trigger,
  wrapperClassName,
  ...props
}: NativeProps & {
  placeholder?: string;
  /** Draw your own button (it must use `ref` and `onClick`) instead of the standard field. */
  trigger?: DateTrigger;
  wrapperClassName?: string;
}) {
  const native = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [view, setView] = useState<"days" | "months" | "years">("days");
  const [shown, setShown] = useState({ y: 2026, m: 0 });
  const [focus, setFocus] = useState("");
  const min = props.min ? String(props.min) : "";
  const max = props.max ? String(props.max) : "";

  // Mirror the native input's value after every render (it may be controlled by the parent).
  /* eslint-disable-next-line react-hooks/exhaustive-deps */
  useEffect(() => {
    const v = native.current?.value ?? "";
    setValue((p) => (p === v ? p : v));
  });

  const today = teamToday();
  const blocked = (d: string) => (!!min && d < min) || (!!max && d > max);

  const show = () => {
    if (props.disabled) return;
    const start = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : max && today > max ? max : min && today < min ? min : today;
    const p = parse(start);
    setShown({ y: p.y, m: p.m });
    setFocus(start);
    setView("days");
    setOpen(true);
  };

  const commit = (v: string) => {
    const el = native.current;
    if (el && el.value !== v) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    setOpen(false);
    button.current?.focus();
  };

  // Keep keyboard focus on the day the arrow keys moved to.
  useEffect(() => {
    if (open && view === "days") grid.current?.querySelector<HTMLButtonElement>(`[data-date="${focus}"]`)?.focus();
  }, [open, view, focus, shown]);

  const step = (e: React.KeyboardEvent) => {
    const delta: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in delta) {
      e.preventDefault();
      const next = addDays(focus, delta[e.key]);
      setFocus(next);
      const p = parse(next);
      setShown({ y: p.y, m: p.m });
    } else if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      moveMonth(e.key === "PageUp" ? -1 : 1);
    }
  };

  const moveMonth = (by: number) => {
    const t = shown.y * 12 + shown.m + by;
    const y = Math.floor(t / 12);
    const m = ((t % 12) + 12) % 12;
    setShown({ y, m });
    const f = parse(focus);
    setFocus(iso(y, m, Math.min(f.d, daysIn(y, m))));
  };

  const lead = weekday(shown.y, shown.m, 1);
  const decade = Math.floor(shown.y / 12) * 12;

  return (
    <div className={cx("relative", wrapperClassName)}>
      {trigger ? (
        trigger({ ref: button, onClick: () => (open ? setOpen(false) : show()), open, value })
      ) : (
        <button
          ref={button}
          type="button"
          disabled={props.disabled}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => (open ? setOpen(false) : show())}
          className={cx(controlClass, "flex cursor-pointer items-center justify-between gap-2 text-left", open && "border-focus ring-3 ring-focus/20")}
        >
          <span className={cx("truncate", !value && "text-placeholder")}>
            {value ? formatDay(value, { day: "numeric", month: "short", year: "numeric" }) : placeholder}
          </span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-4 shrink-0 text-muted">
            <rect x="3.5" y="5" width="17" height="15" rx="2" />
            <path d="M8 3v4M16 3v4M3.5 10h17" />
          </svg>
        </button>
      )}
      <input ref={native} type="date" tabIndex={-1} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full opacity-0" {...props} />

      <Popover anchor={button} open={open} onClose={() => setOpen(false)} role="dialog" aria-label="Choose a date" className="w-[18.5rem] p-3">
        <div className="mb-2 flex items-center justify-between">
          <button type="button" aria-label="Previous" className={navBtn} onClick={() => (view === "days" ? moveMonth(-1) : setShown((s) => ({ ...s, y: s.y - (view === "years" ? 12 : 1) })))}>
            <Arrow dir="left" />
          </button>
          <button
            type="button"
            onClick={() => setView(view === "days" ? "months" : view === "months" ? "years" : "days")}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold text-fg outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-focus"
          >
            {view === "days" ? `${MONTHS[shown.m]} ${shown.y}` : view === "months" ? shown.y : `${decade} – ${decade + 11}`}
            <Chevron className="size-3.5 text-muted" />
          </button>
          <button type="button" aria-label="Next" className={navBtn} onClick={() => (view === "days" ? moveMonth(1) : setShown((s) => ({ ...s, y: s.y + (view === "years" ? 12 : 1) })))}>
            <Arrow dir="right" />
          </button>
        </div>

        {view === "days" && (
          <div ref={grid} onKeyDown={step}>
            <div className="grid grid-cols-7 text-center text-2xs font-medium text-muted">
              {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
                <span key={d} className="py-1">{d}</span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-y-0.5">
              {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
              {Array.from({ length: daysIn(shown.y, shown.m) }, (_, i) => {
                const d = iso(shown.y, shown.m, i + 1);
                const off = blocked(d);
                const sel = d === value;
                return (
                  <button
                    key={d}
                    type="button"
                    data-date={d}
                    disabled={off}
                    tabIndex={d === focus ? 0 : -1}
                    aria-label={formatDay(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                    aria-pressed={sel}
                    onClick={() => commit(d)}
                    className={cx(
                      "mx-auto grid size-9 place-items-center rounded-lg text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus",
                      sel ? "bg-primary font-semibold text-on-brand" : "text-fg hover:bg-hover",
                      !sel && d === today && "font-semibold text-brand-fg ring-1 ring-inset ring-primary/50",
                      off && "cursor-not-allowed text-muted opacity-40 hover:bg-transparent",
                    )}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {view === "months" && (
          <div className="grid grid-cols-3 gap-1">
            {MONTHS.map((name, m) => {
              const off = (!!min && iso(shown.y, m, daysIn(shown.y, m)) < min) || (!!max && iso(shown.y, m, 1) > max);
              const sel = value.startsWith(`${shown.y}-${pad(m + 1)}`);
              return (
                <button
                  key={name}
                  type="button"
                  disabled={off}
                  onClick={() => {
                    setShown((s) => ({ ...s, m }));
                    setFocus(iso(shown.y, m, 1));
                    setView("days");
                  }}
                  className={cx("rounded-lg px-2 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-focus", sel ? "bg-primary font-semibold text-on-brand" : "text-fg hover:bg-hover", off && "opacity-40")}
                >
                  {name.slice(0, 3)}
                </button>
              );
            })}
          </div>
        )}

        {view === "years" && (
          <div className="grid grid-cols-3 gap-1">
            {Array.from({ length: 12 }, (_, i) => decade + i).map((y) => {
              const off = (!!min && iso(y, 11, 31) < min) || (!!max && iso(y, 0, 1) > max);
              const sel = value.startsWith(String(y));
              return (
                <button
                  key={y}
                  type="button"
                  disabled={off}
                  onClick={() => {
                    setShown((s) => ({ ...s, y }));
                    setView("months");
                  }}
                  className={cx("rounded-lg px-2 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-focus", sel ? "bg-primary font-semibold text-on-brand" : "text-fg hover:bg-hover", off && "opacity-40")}
                >
                  {y}
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-2 flex items-center justify-between border-t border-line-subtle pt-2">
          <button type="button" className={footBtn} disabled={blocked(today)} onClick={() => commit(today)}>
            Today
          </button>
          {!props.required && value && (
            <button type="button" className={footBtn} onClick={() => commit("")}>
              Clear
            </button>
          )}
        </div>
      </Popover>
    </div>
  );
}
