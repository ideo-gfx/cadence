"use client";

import { useEffect } from "react";
import { FRESH_COOKIE } from "@/lib/cpin-names";

/**
 * In the installed app, ask for the CPIN again after a fresh launch (for example
 * once the phone has been switched off and on). A launch counts as unlocked when
 * the CPIN was typed within the last minute, or this launch already passed once.
 */
export function LockGuard() {
  useEffect(() => {
    if (!window.matchMedia("(display-mode: standalone)").matches) return;
    if (sessionStorage.getItem("cadence-cpin") === "1") return;
    if (document.cookie.split("; ").some((c) => c === `${FRESH_COOKIE}=1`)) {
      sessionStorage.setItem("cadence-cpin", "1");
      return;
    }
    window.location.replace("/cpin/relock");
  }, []);
  return null;
}
