"use client";

import { useEffect } from "react";

/**
 * Sends the person to another screen from a page under (app).
 * A server redirect() from a page behind loading.tsx crashes Next 15 on a full
 * load (React error #310), so the page renders this instead.
 */
export function Forward({ to }: { to: string }) {
  useEffect(() => {
    window.location.replace(to);
  }, [to]);
  return null;
}
