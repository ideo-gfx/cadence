"use client";

import { Button, RhythmMark, buttonClass, cx } from "@/components/ui";

export type ErrorKind = "offline" | "notfound" | "server" | "down";

type Copy = {
  /** "you": nothing wrong on our side. "us": our problem. */
  side: "you" | "us";
  eyebrow: string;
  tag: string;
  head: string;
  body: string;
  status: string;
};

const COPY: Record<ErrorKind, Copy> = {
  offline: {
    side: "you",
    eyebrow: "No connection",
    tag: "Not us, it's you.",
    head: "Your internet seems to be down",
    body: "Check your Wi-Fi or mobile data. Cadence will reconnect on its own, and nothing you typed is lost.",
    status: "Waiting for your connection…",
  },
  notfound: {
    side: "you",
    eyebrow: "Error 404",
    tag: "Not us, it's you.",
    head: "This page doesn't exist",
    body: "The link may be old or mistyped. Head back home and pick up from there.",
    status: "Page not found",
  },
  server: {
    side: "us",
    eyebrow: "Error 500",
    tag: "Not you, it's us.",
    head: "Something broke on our side",
    body: "We're fixing this on high priority. Nothing you did caused it. Please try again in a few minutes.",
    status: "Our team has been alerted",
  },
  down: {
    side: "us",
    eyebrow: "Service unavailable",
    tag: "Not you, it's us.",
    head: "Cadence is taking a short break",
    body: "Our servers aren't responding right now. We're working on it as our top priority and will be back shortly.",
    status: "Fix in progress",
  },
};

const TONE = {
  you: { text: "text-warning", bg: "bg-warning/15", ring: "border-warning/40", dot: "bg-warning", glow: "from-warning/20" },
  us: { text: "text-danger", bg: "bg-danger/15", ring: "border-danger/40", dot: "bg-danger", glow: "from-danger/20" },
};

function Glyph({ kind }: { kind: ErrorKind }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (kind === "offline")
    return (
      <svg viewBox="0 0 48 48" className="size-full" aria-hidden {...p}>
        <path d="M6 18a26 26 0 0 1 36 0M12 25a17 17 0 0 1 24 0M18 32a8 8 0 0 1 12 0" />
        <circle cx="24" cy="38" r="1.6" fill="currentColor" />
        <path d="M8 8l32 32" />
      </svg>
    );
  if (kind === "notfound")
    return (
      <svg viewBox="0 0 48 48" className="size-full" aria-hidden {...p}>
        <circle cx="21" cy="21" r="12" />
        <path d="M30 30l11 11" />
        <path d="M17.5 18a3.5 3.5 0 1 1 5 3.2c-1 .6-1.5 1.2-1.5 2.3" />
        <circle cx="21" cy="27" r=".8" fill="currentColor" />
      </svg>
    );
  if (kind === "server")
    return (
      <svg viewBox="0 0 48 48" className="size-full" aria-hidden {...p}>
        <path d="M24 6L4 41h40L24 6z" />
        <path d="M24 19v10" />
        <circle cx="24" cy="35" r="1.2" fill="currentColor" />
      </svg>
    );
  return (
    <svg viewBox="0 0 48 48" className="size-full" aria-hidden {...p}>
      <circle cx="24" cy="24" r="17" />
      <path d="M24 13v11l7 4" />
    </svg>
  );
}

/**
 * A friendly full-height error screen. Two voices: "Not us, it's you" when the
 * cause is on the visitor's side (connection, bad link), "Not you, it's us"
 * when it is ours.
 */
export function ErrorScreen({
  kind,
  reference,
  onRetry,
  fullscreen = false,
  statusOverride,
}: {
  kind: ErrorKind;
  /** A short code the person can quote to support. */
  reference?: string;
  onRetry?: () => void;
  /** True where there is no app frame around it (root errors, offline overlay). */
  fullscreen?: boolean;
  statusOverride?: string;
}) {
  const c = COPY[kind];
  const t = TONE[c.side];
  const retryLabel = kind === "down" ? "Refresh" : "Try again";
  return (
    <div
      role={kind === "offline" ? "alert" : undefined}
      className={cx(
        "relative flex items-center justify-center overflow-hidden bg-page px-6 py-16",
        fullscreen ? "min-h-screen" : "min-h-[calc(100vh-8rem)]",
      )}
    >
      <div className={cx("pointer-events-none absolute -top-24 left-1/2 h-72 w-[40rem] max-w-full -translate-x-1/2 rounded-full bg-gradient-to-b to-transparent blur-3xl", t.glow)} />
      <div className="relative z-10 flex max-w-md flex-col items-center text-center">
        <div className={cx("relative grid size-36 place-items-center rounded-full border", t.ring, t.bg)}>
          <span className={cx("absolute inset-0 scale-125 rounded-full border opacity-40", t.ring)} />
          <span className={cx("absolute inset-0 scale-150 rounded-full border opacity-20", t.ring)} />
          <RhythmMark className="text-5xl opacity-40" />
          <span className={cx("absolute -bottom-1 -right-1 grid size-14 place-items-center rounded-full border-2 border-page bg-surface p-3", t.text)}>
            <Glyph kind={kind} />
          </span>
        </div>
        <p className={cx("mt-12 text-2xs font-semibold uppercase tracking-wider", t.text)}>{c.eyebrow}</p>
        <h1 className="mt-2 text-[2rem] font-semibold leading-tight tracking-tight text-fg">{c.tag}</h1>
        <p className="mt-1 text-md font-medium text-fg-secondary">{c.head}</p>
        <p className="mt-3 max-w-sm text-sm text-muted">{c.body}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {kind === "notfound" ? (
            <>
              {/* A plain anchor, so it also works when the app itself failed to load. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/" className={buttonClass()}>Go to Home</a>
              <Button type="button" variant="secondary" onClick={() => history.back()}>Go back</Button>
            </>
          ) : (
            <>
              <Button type="button" onClick={onRetry ?? (() => location.reload())}>{retryLabel}</Button>
              {kind !== "offline" && (
                // eslint-disable-next-line @next/next/no-html-link-for-pages
                <a href="/" className={buttonClass({ variant: "secondary" })}>Go to Home</a>
              )}
            </>
          )}
        </div>
        <div className="mt-5 flex items-center gap-3">
          <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line-subtle bg-surface px-3 py-1 text-xs text-fg-secondary">
            <span className={cx("size-2 shrink-0 animate-pulse rounded-full motion-reduce:animate-none", t.dot)} />
            {statusOverride ?? c.status}
          </span>
          {reference && <span className="text-xs text-muted">Ref {reference}</span>}
        </div>
      </div>
    </div>
  );
}
