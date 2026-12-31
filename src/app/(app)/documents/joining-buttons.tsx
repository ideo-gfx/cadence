"use client";

import { useState } from "react";
import { Button, Input } from "@/components/ui";
import { remind, reviewItem, sendForms, type Result } from "../joining/actions";

// A full reload after a change. Refreshing in place (router.refresh, useTransition, or the
// action's own revalidation) sometimes left this screen one click behind.
function useRun() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  async function run(action: () => Promise<Result>, reload = true) {
    setBusy(true);
    try {
      const r = await action();
      setResult(r);
      if (r.ok && reload && !r.warn) return window.location.reload(); // stays busy until the new page is in
    } catch {
      setResult({ ok: false, message: "Couldn't save. Check your connection and try again." });
    }
    setBusy(false);
  }
  return { busy, result, run };
}
const Message = ({ r }: { r: Result | null }) => (r ? <span className={`text-xs ${r.ok && !r.warn ? "text-success" : "text-danger"}`}>{r.message}</span> : null);

export function SendButton({ ids, label, primary }: { ids: string[]; label: string; primary?: boolean }) {
  const { busy, result, run } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <Message r={result} />
      <Button type="button" size={primary ? "md" : "sm"} variant={primary ? "primary" : "secondary"} disabled={busy} onClick={() => run(() => sendForms(ids))}>{label}</Button>
    </span>
  );
}

export function RemindButton({ id }: { id: string }) {
  const { busy, result, run } = useRun();
  return result?.ok ? <Message r={result} /> : <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => run(() => remind(id), false)}>Remind</Button>;
}

/** Everyone uses the same address; the person has to sign in to see their own form. */
export function CopyLink() {
  const [copied, setCopied] = useState(false);
  return (
    <Button type="button" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(`${window.location.origin}/joining`); setCopied(true); }}>
      {copied ? "Link copied" : "Copy form link"}
    </Button>
  );
}

export function ReviewButtons({ id, path, status }: { id: string; path: string; status: string }) {
  const { busy, result, run } = useRun();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  if (asking && status !== "returned") {
    return (
      <span className="flex flex-wrap items-center justify-end gap-2">
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What is wrong?" aria-label="What is wrong?" className="w-56" autoFocus />
        <Button type="button" size="sm" disabled={busy || !note.trim()} onClick={() => run(() => reviewItem(id, path, false, note))}>Send back</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
        {result && !result.ok && <Message r={result} />}
      </span>
    );
  }
  return (
    <>
      {(status === "submitted" || status === "verified") && <Button type="button" size="sm" variant="secondary" onClick={() => setAsking(true)}>Send back</Button>}
      {status === "submitted" && <Button type="button" size="sm" disabled={busy} onClick={() => run(() => reviewItem(id, path, true, ""))}>Verify</Button>}
      {result && !result.ok && <Message r={result} />}
    </>
  );
}
