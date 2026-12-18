"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { sendWelcomeEmails, type ActionState } from "./actions";

/** Two-step so it can't be sent by a stray click. */
export function WelcomeEmailButton() {
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<ActionState>(null);
  const [pending, start] = useTransition();

  if (!confirming) {
    return (
      <div className="flex items-center gap-3">
        {result && <span className={result.ok ? "text-xs text-muted" : "text-xs text-danger"}>{result.message}</span>}
        <Button variant="secondary" onClick={() => { setResult(null); setConfirming(true); }}>
          Send welcome email
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted">Email everyone who hasn&apos;t had it?</span>
      <Button
        disabled={pending}
        onClick={() => start(async () => { setResult(await sendWelcomeEmails()); setConfirming(false); })}
      >
        {pending ? "Sending..." : "Yes, send"}
      </Button>
      <Button variant="ghost" disabled={pending} onClick={() => setConfirming(false)}>Cancel</Button>
    </div>
  );
}
