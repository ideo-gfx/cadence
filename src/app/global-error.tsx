"use client";

import { ErrorBoundaryView } from "@/components/ErrorBoundaryView";
import "./globals.css";

// The last resort: replaces the whole page, including the root layout.
export default function GlobalError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en" data-theme="dark">
      <body>
        <ErrorBoundaryView {...props} fullscreen />
      </body>
    </html>
  );
}
