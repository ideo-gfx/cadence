"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type Mode = "installed" | "prompt" | "ios" | "manual";

// Install Cadence as an app on Android (Chrome install prompt) and iPhone/iPad (Add to Home Screen steps).
export function InstallApp() {
  const [mode, setMode] = useState<Mode | null>(null);
  const [event, setEvent] = useState<PromptEvent | null>(null);

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    const ua = navigator.userAgent;
    const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    setMode(standalone ? "installed" : ios ? "ios" : "manual");
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e as PromptEvent);
      setMode("prompt");
    };
    const onInstalled = () => setMode("installed");
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!mode) return null;

  async function install() {
    if (!event) return;
    await event.prompt();
    const { outcome } = await event.userChoice;
    setEvent(null);
    if (outcome === "accepted") setMode("installed");
    else setMode("manual");
  }

  return (
    <div>
      {mode === "installed" && <p className="text-sm text-fg-secondary">Cadence is installed on this device. Open it from your home screen.</p>}
      {mode === "prompt" && (
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm text-fg-secondary">Add Cadence to your home screen. It opens full screen, like any other app.</p>
          <Button size="sm" onClick={install}>Install App</Button>
        </div>
      )}
      {mode === "ios" && (
        <div className="text-sm text-fg-secondary">
          <p>On iPhone or iPad, add Cadence from Safari:</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Open this page in Safari (not inside another app).</li>
            <li>Tap the Share button at the bottom of the screen.</li>
            <li>Scroll down and tap <span className="font-medium text-fg">Add to Home Screen</span>.</li>
            <li>Tap <span className="font-medium text-fg">Add</span>. Cadence now sits on your home screen.</li>
          </ol>
        </div>
      )}
      {mode === "manual" && (
        <div className="text-sm text-fg-secondary">
          <p>On Android, open Cadence in Chrome and install it from the menu:</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Tap the <span className="font-medium text-fg">⋮</span> menu at the top right of Chrome.</li>
            <li>Tap <span className="font-medium text-fg">Install app</span> (or <span className="font-medium text-fg">Add to Home screen</span>).</li>
            <li>Confirm. Cadence now sits on your home screen.</li>
          </ol>
          <p className="mt-2 text-xs text-muted">On iPhone or iPad, open this page in Safari to see the steps. If Chrome shows no install option, you may have it installed already.</p>
        </div>
      )}
    </div>
  );
}
