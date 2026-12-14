"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cx } from "./cx";

/**
 * A floating panel under (or above) an anchor element, for the Select, date and
 * time pickers. It sits in a portal with fixed positioning, so it is never
 * clipped by a card or table, and it closes on Escape, an outside click, or
 * when the page scrolls or resizes.
 */
export function Popover({
  anchor,
  open,
  onClose,
  children,
  className,
  matchWidth,
  role,
  ...rest
}: {
  anchor: React.RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  /** Make the panel at least as wide as the anchor. */
  matchWidth?: boolean;
  role?: string;
} & Omit<React.HTMLAttributes<HTMLDivElement>, "className" | "children" | "role">) {
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; minWidth?: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const p = panel.current;
      if (!a || !p) return;
      const below = window.innerHeight - a.bottom;
      const flip = below < p.offsetHeight + 12 && a.top > below;
      const top = flip ? Math.max(8, a.top - p.offsetHeight - 4) : a.bottom + 4;
      const left = Math.min(Math.max(8, a.left), Math.max(8, window.innerWidth - p.offsetWidth - 8));
      setPos({ top, left, minWidth: matchWidth ? a.width : undefined });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, anchor, matchWidth, children]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose();
    };
    const onScroll = (e: Event) => {
      if (panel.current?.contains(e.target as Node)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        anchor.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, anchor, onClose]);

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={panel}
      role={role}
      style={{ position: "fixed", top: pos?.top ?? 0, left: pos?.left ?? 0, minWidth: pos?.minWidth, visibility: pos ? "visible" : "hidden" }}
      className={cx(
        "z-50 rounded-xl border border-line-subtle bg-surface p-1 text-fg shadow-meld-md outline-none",
        className,
      )}
      {...rest}
    >
      {children}
    </div>,
    document.body,
  );
}
