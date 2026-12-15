"use client";

import { useEffect, useRef, useState } from "react";
import { controlClass } from "./Field";
import { Popover } from "./Popover";
import { cx } from "./cx";

type NativeProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "className">;

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const pad = (n: number) => String(n).padStart(2, "0");

/** "14:05" to hour 2, minute 5, PM. */
function split(v: string) {
  if (!/^\d{2}:\d{2}/.test(v)) return null;
  const h24 = Number(v.slice(0, 2));
  return { h: h24 % 12 || 12, m: Number(v.slice(3, 5)), pm: h24 >= 12 };
}
const join = (h: number, m: number, pm: boolean) => `${pad((h % 12) + (pm ? 12 : 0))}:${pad(m)}`;
export const showTime = (v: string) => {
  const t = split(v);
  return t ? `${t.h}:${pad(t.m)} ${t.pm ? "PM" : "AM"}` : "";
};

const cell = "mx-auto grid h-9 w-full place-items-center rounded-lg text-sm outline-none focus-visible:ring-2 focus-visible:ring-focus";

function Column({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="listbox" aria-label={label} className="relative max-h-56 w-16 overflow-y-auto px-1">
      {children}
    </div>
  );
}

/**
 * Meld time picker. Same props as <input type="time"> (name, value or
 * defaultValue, required, disabled, onChange; values are "HH:MM"), with hour,
 * minute and AM/PM lists instead of the browser's.
 */
export function TimeField({ placeholder = "Select a time", ...props }: NativeProps & { placeholder?: string }) {
  const native = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");

  // Mirror the native input's value after every render (it may be controlled by the parent).
  /* eslint-disable-next-line react-hooks/exhaustive-deps */
  useEffect(() => {
    const v = native.current?.value ?? "";
    setValue((p) => (p === v ? p : v));
  });

  // Bring the chosen hour and minute into view when the panel opens. Scroll each list itself:
  // scrollIntoView would also scroll the page, and the popover closes when the page scrolls.
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelectorAll<HTMLElement>('[aria-selected="true"]').forEach((el) => {
      const list = el.parentElement;
      if (list) list.scrollTop = el.offsetTop - list.clientHeight / 2 + el.offsetHeight / 2;
    });
  }, [open]);

  const set = (v: string) => {
    // Show it straight away: an uncontrolled field has no parent re-render to refresh the display.
    setValue(v);
    const el = native.current;
    if (el && el.value !== v) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  };
  const cur = split(value) ?? { h: 9, m: 0, pm: false };
  const chosen = split(value);

  const item = (selected: boolean) => cx(cell, selected ? "bg-primary font-semibold text-on-brand" : "text-fg hover:bg-hover");

  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        disabled={props.disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => !props.disabled && setOpen((o) => !o)}
        className={cx(controlClass, "flex cursor-pointer items-center justify-between gap-2 text-left", open && "border-focus ring-3 ring-focus/20")}
      >
        <span className={cx("truncate", !value && "text-placeholder")}>{value ? showTime(value) : placeholder}</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-4 shrink-0 text-muted">
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </svg>
      </button>
      <input ref={native} type="time" tabIndex={-1} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full opacity-0" {...props} />

      <Popover anchor={button} open={open} onClose={() => setOpen(false)} role="dialog" aria-label="Choose a time" className="p-2">
        <div ref={panel} className="flex gap-1">
          <Column label="Hour">
            {HOURS.map((h) => (
              <button key={h} type="button" role="option" aria-selected={chosen?.h === h} className={item(chosen?.h === h)} onClick={() => set(join(h, cur.m, cur.pm))}>
                {pad(h)}
              </button>
            ))}
          </Column>
          <Column label="Minute">
            {MINUTES.map((m) => (
              <button key={m} type="button" role="option" aria-selected={chosen?.m === m} className={item(chosen?.m === m)} onClick={() => set(join(cur.h, m, cur.pm))}>
                {pad(m)}
              </button>
            ))}
          </Column>
          <Column label="AM or PM">
            {[false, true].map((pm) => (
              <button key={String(pm)} type="button" role="option" aria-selected={chosen?.pm === pm} className={item(chosen?.pm === pm)} onClick={() => set(join(cur.h, cur.m, pm))}>
                {pm ? "PM" : "AM"}
              </button>
            ))}
          </Column>
        </div>
        <div className="mt-2 flex items-center justify-between border-t border-line-subtle px-1 pt-2">
          {!props.required && value ? (
            <button type="button" className="rounded-lg px-2.5 py-1 text-xs font-medium text-brand-fg hover:bg-hover" onClick={() => {
                set("");
                setOpen(false);
              }}>
              Clear
            </button>
          ) : (
            <span />
          )}
          <button type="button" className="rounded-lg px-2.5 py-1 text-xs font-medium text-brand-fg hover:bg-hover" onClick={() => {
              if (!value) set(join(cur.h, cur.m, cur.pm));
              setOpen(false);
              button.current?.focus();
            }}>
            Done
          </button>
        </div>
      </Popover>
    </div>
  );
}
