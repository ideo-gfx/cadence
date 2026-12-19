"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { isTrackable } from "@/lib/usage";

type Ev = { kind: "view" | "click" | "rage"; path: string; from?: string; target?: string; x?: number; y?: number; desktop?: boolean };

const NOTICE_KEY = "cadence-usage-notice";

/** Label for a clicked thing. Never the text a person typed, and only names the app itself set. */
function labelOf(el: Element | null): string {
  const t = el?.closest("[data-track],button,a,[role=button],input,select,textarea,summary");
  if (!t) return "page";
  const named = t.getAttribute("data-track");
  if (named) return named;
  if (t.closest("nav")) return `nav ${t.getAttribute("href") ?? ""}`.trim();
  if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement) return `field ${t.type || t.tagName.toLowerCase()}`;
  const href = t.getAttribute("href");
  if (href && href.startsWith("/")) return `link ${href.split("?")[0]}`;
  return t.getAttribute("aria-label")?.slice(0, 40) || t.tagName.toLowerCase();
}

/**
 * Records which screens and buttons are used, so the team can see how Cadence is used.
 * Never records what is typed, and never runs on pay, HR, review or sign-in screens.
 */
export function UsageTracker() {
  const pathname = usePathname();
  const queue = useRef<Ev[]>([]);
  const prev = useRef<string | undefined>(undefined);
  const session = useRef("");
  const [notice, setNotice] = useState(false);

  useEffect(() => {
    // Skip the heatmap preview frame, so looking at a heatmap does not add to it.
    if (window.self !== window.top) return;
    session.current = sessionStorage.getItem("cadence-sid") ?? Math.random().toString(36).slice(2, 12);
    sessionStorage.setItem("cadence-sid", session.current);
    if (!localStorage.getItem(NOTICE_KEY)) setNotice(true);

    const flush = () => {
      if (!queue.current.length) return;
      const body = JSON.stringify({ session: session.current, events: queue.current.splice(0, 40) });
      if (!navigator.sendBeacon?.("/api/usage", body)) fetch("/api/usage", { method: "POST", body, keepalive: true }).catch(() => {});
    };
    let last = { t: 0, x: 0, y: 0, n: 0 };
    const onClick = (e: MouseEvent) => {
      const path = location.pathname;
      if (!isTrackable(path)) return;
      const w = document.documentElement.scrollWidth || 1;
      const x = Math.round((e.pageX / w) * 1000);
      const y = Math.round(e.pageY);
      const now = Date.now();
      // Three fast clicks in one spot = a rage click: something looks like it should work and does not.
      last = now - last.t < 700 && Math.abs(e.pageX - last.x) < 30 && Math.abs(e.pageY - last.y) < 30 ? { t: now, x: e.pageX, y: e.pageY, n: last.n + 1 } : { t: now, x: e.pageX, y: e.pageY, n: 1 };
      const target = labelOf(e.target as Element);
      queue.current.push({ kind: last.n === 3 ? "rage" : "click", path, target, x, y, desktop: window.innerWidth >= 1024 });
      if (queue.current.length >= 15) flush();
    };
    const timer = setInterval(flush, 5000);
    const onHide = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("click", onClick, true);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      clearInterval(timer);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  useEffect(() => {
    if (window.self !== window.top) return;
    if (isTrackable(pathname)) queue.current.push({ kind: "view", path: pathname, from: prev.current });
    prev.current = pathname;
  }, [pathname]);

  if (!notice) return null;
  return (
    <div className="fixed bottom-4 left-4 right-4 z-[60] mx-auto max-w-md rounded-xl border border-line-subtle bg-surface p-4 shadow-meld-sm sm:left-auto sm:right-6 sm:mx-0">
      <p className="text-sm font-medium text-fg">How Cadence is used</p>
      <p className="mt-1 text-sm text-muted">
        Cadence notes which screens and buttons are used, to make the app better. It never records what you type, or any pay, bank, HR or review information.
      </p>
      <button
        type="button"
        data-track="usage notice ok"
        onClick={() => {
          localStorage.setItem(NOTICE_KEY, "1");
          setNotice(false);
        }}
        className="mt-3 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-on-brand"
      >
        Got it
      </button>
    </div>
  );
}
