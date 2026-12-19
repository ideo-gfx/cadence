"use client";

import { ErrorBoundaryView } from "@/components/ErrorBoundaryView";

// Inside the app frame, so the side navigation stays on screen.
export default function Error(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorBoundaryView {...props} />;
}
