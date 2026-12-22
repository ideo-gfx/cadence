"use client";

import { useEffect, useState } from "react";
import { ErrorScreen } from "@/components/ErrorScreen";

/**
 * Covers the page with the "Not us, it's you" screen while the browser is
 * offline, checks again every few seconds, and clears itself when the
 * connection is back.
 */
export function OfflineGate() {
  const [offline, setOffline] = useState(false);
  const [back, setBack] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const down = () => setOffline(true);
    const up = () => {
      setOffline((was) => {
        if (was) {
          setBack(true);
          setTimeout(() => setBack(false), 2500);
        }
        return false;
      });
    };
    if (!navigator.onLine) down();
    window.addEventListener("offline", down);
    window.addEventListener("online", up);
    return () => {
      window.removeEventListener("offline", down);
      window.removeEventListener("online", up);
    };
  }, []);

  async function check() {
    setChecking(true);
    try {
      const r = await fetch(`/manifest.webmanifest?ping=${Date.now()}`, { cache: "no-store" });
      if (r.ok || r.status < 500) window.dispatchEvent(new Event("online"));
    } catch {
      /* still offline */
    }
    setChecking(false);
  }

  useEffect(() => {
    if (!offline) return;
    const t = setInterval(check, 5000);
    return () => clearInterval(t);
  }, [offline]);

  return (
    <>
      {offline && (
        <div className="fixed inset-0 z-[100] overflow-auto bg-page">
          <ErrorScreen kind="offline" fullscreen onRetry={check} statusOverride={checking ? "Checking…" : undefined} />
        </div>
      )}
      {back && (
        <div role="status" className="fixed bottom-4 left-1/2 z-[100] -translate-x-1/2 rounded-full border border-success/40 bg-surface px-4 py-2 text-sm text-fg shadow-meld-lg">
          <span className="mr-2 inline-block size-2 rounded-full bg-success" />
          You&apos;re back online
        </div>
      )}
    </>
  );
}
