"use client";

import { useEffect } from "react";
import { ErrorScreen } from "@/components/ErrorScreen";
import { classifyError } from "@/lib/errorKind";

/** Shared body of the error.tsx files: picks the right screen and offers a retry. */
export function ErrorBoundaryView({
  error,
  reset,
  fullscreen,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  fullscreen?: boolean;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const kind = classifyError(error);
  return (
    <ErrorScreen
      kind={kind}
      fullscreen={fullscreen}
      reference={error.digest?.slice(0, 8).toUpperCase()}
      // A script that failed to load needs a real reload, not just a re-render.
      onRetry={kind === "down" ? () => location.reload() : reset}
    />
  );
}
