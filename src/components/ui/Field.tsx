"use client";

import { useEffect, useRef, useState } from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";
import { Popover } from "./Popover";

/** The look shared by every form control: inputs, selects, date and time pickers. */
export const controlClass = cx(
  "h-10 w-full rounded-lg border border-control-line bg-control px-3 text-sm text-fg",
  "placeholder:text-placeholder transition-colors hover:border-line-interactive",
  "outline-none focus:border-focus focus:ring-3 focus:ring-focus/20",
  "disabled:cursor-not-allowed disabled:opacity-60",
);

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(controlClass, className)} {...props} />;
}

export const Chevron = ({ className }: { className?: string }) => <Icon name="chevron-down" size={16} className={className} />;

type Item = { kind: "group"; label: string } | { kind: "option"; value: string; text: string; disabled: boolean };

function readItems(el: HTMLSelectElement): Item[] {
  const out: Item[] = [];
  const opt = (o: HTMLOptionElement) => out.push({ kind: "option", value: o.value, text: o.text, disabled: o.disabled });
  for (const child of Array.from(el.children)) {
    if (child instanceof HTMLOptGroupElement) {
      out.push({ kind: "group", label: child.label });
      for (const o of Array.from(child.children)) if (o instanceof HTMLOptionElement) opt(o);
    } else if (child instanceof HTMLOptionElement) opt(child);
  }
  return out;
}

/**
 * Meld select: a button and a themed list instead of the browser's dropdown.
 * It takes the same props and <option>/<optgroup> children as a native
 * <select>, which stays in the page (hidden) so forms, required checks and
 * onChange keep working as before.
 */
export function Select({ className, children, colors, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { colors?: Record<string, { box: string; text: string }> }) {
  const native = useRef<HTMLSelectElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [label, setLabel] = useState("");
  const [placeholder, setPlaceholder] = useState(false);
  const [active, setActive] = useState(-1);

  // Mirror whatever the native select currently shows (it may be controlled by the parent).
  // Runs after every render on purpose; the state setters bail out when nothing changed.
  /* eslint-disable react-hooks/exhaustive-deps */
  useEffect(() => {
    const el = native.current;
    if (!el) return;
    const o = el.selectedOptions[0];
    setLabel(o?.text ?? "");
    setPlaceholder(!o || o.value === "");
  });
  /* eslint-enable react-hooks/exhaustive-deps */

  const show = () => {
    const el = native.current;
    if (!el || props.disabled) return;
    const list = readItems(el);
    setItems(list);
    const at = list.findIndex((i) => i.kind === "option" && i.value === el.value);
    setActive(at >= 0 ? at : list.findIndex((i) => i.kind === "option" && !i.disabled));
    setOpen(true);
  };

  const pick = (value: string) => {
    const el = native.current;
    if (el && el.value !== value) {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(el, value);
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    setOpen(false);
    button.current?.focus();
  };

  const move = (dir: 1 | -1) => {
    let i = active;
    for (let n = 0; n < items.length; n++) {
      i = (i + dir + items.length) % items.length;
      const it = items[i];
      if (it.kind === "option" && !it.disabled) return setActive(i);
    }
  };

  useEffect(() => {
    if (open) {
      list.current?.focus();
      list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
    }
  }, [open, active]);

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      move(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(-1);
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(items.findIndex((i) => i.kind === "option" && !i.disabled));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const it = items[active];
      if (it?.kind === "option" && !it.disabled) pick(it.value);
    } else if (e.key === "Tab") setOpen(false);
    else if (e.key.length === 1) {
      const k = e.key.toLowerCase();
      const at = items.findIndex((i, n) => n > active && i.kind === "option" && !i.disabled && i.text.toLowerCase().startsWith(k));
      const any = at >= 0 ? at : items.findIndex((i) => i.kind === "option" && !i.disabled && i.text.toLowerCase().startsWith(k));
      if (any >= 0) setActive(any);
    }
  };

  const current = native.current?.value;
  return (
    <div className={cx("relative", className)}>
      <button
        ref={button}
        type="button"
        disabled={props.disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={props["aria-label"]}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            show();
          }
        }}
        className={cx(controlClass, "flex cursor-pointer items-center justify-between gap-2 text-left", open && "border-focus ring-3 ring-focus/20")}
      >
        <span className={cx("truncate", placeholder && "text-placeholder")}>{label || " "}</span>
        <Chevron className={cx("text-muted transition-transform", open && "rotate-180")} />
      </button>
      <select ref={native} tabIndex={-1} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full opacity-0" {...props}>
        {children}
      </select>
      <Popover anchor={button} open={open} onClose={() => setOpen(false)} matchWidth className="max-h-72 overflow-y-auto">
        <div ref={list} role="listbox" tabIndex={-1} onKeyDown={onListKey} className="outline-none">
          {items.map((it, i) =>
            it.kind === "group" ? (
              <p key={`g${i}`} className="px-2.5 pb-1 pt-2 text-2xs font-semibold uppercase tracking-wide text-muted">{it.label}</p>
            ) : (
              <div
                key={`o${i}`}
                role="option"
                aria-selected={it.value === current}
                aria-disabled={it.disabled || undefined}
                data-active={i === active}
                onMouseEnter={() => !it.disabled && setActive(i)}
                onClick={() => !it.disabled && pick(it.value)}
                className={cx(
                  "flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-sm",
                  it.disabled ? "cursor-default text-muted opacity-60" : "text-fg",
                  i === active && !it.disabled && "bg-hover",
                  it.value === current && "font-medium text-brand-fg",
                )}
              >
                <span className="flex items-center gap-2 truncate">
                  {colors?.[it.value] && <span aria-hidden className={cx("size-2 shrink-0 rounded-full bg-current", colors[it.value].text)} />}
                  <span className="truncate">{it.text}</span>
                </span>
                {it.value === current && (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-4 shrink-0">
                    <path d="m5 12 5 5 9-10" />
                  </svg>
                )}
              </div>
            ),
          )}
        </div>
      </Popover>
    </div>
  );
}

export function Checkbox({
  label,
  className,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & { label: React.ReactNode }) {
  return (
    <label className={cx("inline-flex items-center gap-2 text-sm text-fg", props.disabled && "opacity-60", className)}>
      <input type="checkbox" className="size-4 rounded accent-primary" {...props} />
      {label}
    </label>
  );
}

/** A labelled form control, with optional hint text. */
export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1.5 block text-xs font-medium text-fg">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-xs text-muted">{hint}</span>}
    </label>
  );
}
