"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, Input, Notice, Select } from "@/components/ui";
import { concernKinds, concernLabel, type ConcernKind } from "@/lib/pip";
import { acceptPip, approvePip, leadershipDecision, managerDecision, raiseConcern, sendBackPip, sendDraft, withdrawPip, type ActionState } from "./actions";

const area =
  "w-full rounded-lg border border-control-line bg-control px-3 py-2 text-sm text-fg outline-none placeholder:text-placeholder hover:border-line-interactive focus:border-focus focus:ring-3 focus:ring-focus/20";

function useRun() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<ActionState>(null);
  const run = async (fn: () => Promise<ActionState>, after?: () => void) => {
    setBusy(true);
    setMsg(null);
    const res = await fn();
    setMsg(res);
    setBusy(false);
    if (res?.ok) { after?.(); router.refresh(); }
  };
  return { busy, msg, run };
}

export function AcceptButton({ id }: { id: string }) {
  const { busy, msg, run } = useRun();
  return (
    <div className="flex flex-col items-start gap-2">
      <Button disabled={busy} onClick={() => void run(() => acceptPip(id))}>{busy ? "Accepting…" : "Accept PIP"}</Button>
      {msg && <Notice tone={msg.ok ? "success" : "danger"}>{msg.message}</Notice>}
    </div>
  );
}

export function SendDraftButton({ id }: { id: string }) {
  const { busy, msg, run } = useRun();
  return (
    <div className="flex flex-col items-start gap-2">
      <Button disabled={busy} onClick={() => void run(() => sendDraft(id))}>{busy ? "Sending…" : "Send for leadership approval"}</Button>
      {msg && <Notice tone={msg.ok ? "success" : "danger"}>{msg.message}</Notice>}
    </div>
  );
}

export function ConcernForm() {
  const { busy, msg, run } = useRun();
  const [kind, setKind] = useState<ConcernKind>("medical");
  const [body, setBody] = useState("");
  const [need, setNeed] = useState("");
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => { e.preventDefault(); void run(() => raiseConcern({ kind, body, need }), () => { setBody(""); setNeed(""); }); }}
    >
      <Field label="Type">
        <Select value={kind} onChange={(e) => setKind(e.target.value as ConcernKind)}>
          {concernKinds.map((k) => <option key={k} value={k}>{concernLabel[k]}</option>)}
        </Select>
      </Field>
      <Field label="What is happening?">
        <textarea className={area} rows={3} required value={body} onChange={(e) => setBody(e.target.value)} placeholder="Tell us what is affecting your work." />
      </Field>
      <Field label="What do you need?">
        <Input value={need} onChange={(e) => setNeed(e.target.value)} placeholder="For example, more time on goal 1" />
      </Field>
      <p className="text-xs text-muted">Only your manager and leadership can see this. HR is not notified.</p>
      {msg && <Notice tone={msg.ok ? "success" : "danger"}>{msg.message}</Notice>}
      <div><Button type="submit" disabled={busy}>{busy ? "Sending…" : "Submit concern"}</Button></div>
    </form>
  );
}

/** Approve/reject with a note. Used by the manager (first) and by leadership (second). */
export function ConcernDecision({ id, by }: { id: string; by: "manager" | "leadership" }) {
  const { busy, msg, run } = useRun();
  const [note, setNote] = useState("");
  const decide = (approve: boolean) => run(() => (by === "manager" ? managerDecision(id, approve, note) : leadershipDecision(id, approve, note)));
  return (
    <div className="mt-3 grid gap-2">
      <textarea className={area} rows={2} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder={by === "manager" ? "Add a note (required if you reject)" : "Add a note (optional)"} />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={busy} onClick={() => void decide(true)}>{by === "manager" ? "Approve and send to leadership" : "Approve"}</Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void decide(false)}>Reject</Button>
        {by === "manager" && <span className="text-xs text-muted">If rejected, leadership is informed that you rejected it.</span>}
      </div>
      {msg && <Notice tone={msg.ok ? "success" : "danger"}>{msg.message}</Notice>}
    </div>
  );
}

export function WithdrawButton({ id }: { id: string }) {
  const { busy, msg, run } = useRun();
  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant="secondary" disabled={busy} onClick={() => void run(() => withdrawPip(id))}>{busy ? "Withdrawing…" : "Withdraw"}</Button>
      {msg && <Notice tone={msg.ok ? "success" : "danger"}>{msg.message}</Notice>}
    </div>
  );
}

/** Leadership's decision on a new plan: approve and send to the employee, or send back with a note. */
export function PipApproval({ id }: { id: string }) {
  const { busy, msg, run } = useRun();
  const [note, setNote] = useState("");
  return (
    <div className="grid gap-3">
      <textarea className={area} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note for the manager (required if you send it back)" />
      {msg && <Notice tone={msg.ok ? "success" : "danger"}>{msg.message}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void run(() => approvePip(id, note))}>Approve and send to employee</Button>
        <Button variant="secondary" disabled={busy} onClick={() => void run(() => sendBackPip(id, note))}>Send back to manager</Button>
      </div>
    </div>
  );
}
