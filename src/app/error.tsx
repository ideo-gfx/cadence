"use client";

import { ErrorBoundaryView } from "@/components/ErrorBoundaryView";

export default function Error(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorBoundaryView {...props} fullscreen />;
}
