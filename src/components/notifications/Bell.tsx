"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui";
import { desktopEnabled, showDesktopAlert } from "./desktop";
import { syncPush } from "./push";
import { listNotifications, markAllRead, markRead, type NotificationItem } from "./actions";

function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

/** The bell in the top right: unread count, latest alerts, mark as read. Refreshes every 30 seconds. */
export function Bell() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Alerts already seen on this page; null until the first load, so old ones don't pop up.
  const seen = useRef<Set<string> | null>(null);

  // With push on, the service worker shows the pop-ups, so this page must not show them again.
  const pushed = useRef<Promise<boolean> | null>(null);

  const load = useCallback(async () => {
    const r = await listNotifications();
    if (seen.current && desktopEnabled() && !(await pushed.current)) {
      for (const n of r.items) if (!n.read_at && !seen.current.has(n.id)) showDesktopAlert(n.title, n.body, n.href);
    }
    seen.current = new Set(r.items.map((n) => n.id));
    setItems(r.items);
    setUnread(r.unread);
  }, []);

  useEffect(() => {
    pushed.current = syncPush();
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  async function read(n: NotificationItem) {
    if (!n.read_at) {
      setItems((l) => l.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)));
      setUnread((u) => Math.max(0, u - 1));
      await markRead(n.id);
    }
    setOpen(false);
  }

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        onClick={() => {
          setOpen((o) => !o);
          if (!open) load();
        }}
        className="relative flex size-9 items-center justify-center rounded-lg border border-line-subtle bg-surface text-fg-secondary hover:text-fg"
      >
        <Icon name="bell" size={20} />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[11px] font-semibold leading-[18px] text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-line-subtle bg-surface shadow-meld-lg">
          <div className="flex items-center justify-between border-b border-line-subtle px-4 py-3">
            <h2 className="text-sm font-semibold text-fg">Notifications</h2>
            {unread > 0 && (
              <button
                type="button"
                className="text-xs font-medium text-brand-fg hover:underline"
                onClick={async () => {
                  setItems((l) => l.map((x) => ({ ...x, read_at: x.read_at ?? new Date().toISOString() })));
                  setUnread(0);
                  await markAllRead();
                }}
              >
                Mark all read
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted">You&apos;re all caught up.</p>
          ) : (
            <ul className="max-h-96 divide-y divide-line-subtle overflow-y-auto">
              {items.map((n) => {
                const inner = (
                  <div className="flex gap-3 px-4 py-3">
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read_at ? "bg-transparent" : "bg-primary"}`} />
                    <div className="min-w-0">
                      <p className={`text-sm ${n.read_at ? "text-fg-secondary" : "font-medium text-fg"}`}>{n.title}</p>
                      {n.body && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{n.body}</p>}
                      <p className="mt-1 text-xs text-muted">{ago(n.created_at)}</p>
                    </div>
                  </div>
                );
                return (
                  <li key={n.id} className="hover:bg-subtle">
                    {n.href ? (
                      <Link href={n.href} onClick={() => read(n)} className="block">
                        {inner}
                      </Link>
                    ) : (
                      <button type="button" onClick={() => read(n)} className="block w-full text-left">
                        {inner}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
