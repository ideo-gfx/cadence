"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Notice, Select } from "@/components/ui";
import { statusLabel, type TicketStatus } from "@/lib/tickets";
import { assignTicket, postMessage, setStatus, type ActionState } from "./actions";

export function ReplyBox({ ticketId, handler, resolved }: { ticketId: string; handler: boolean; resolved: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [internal, setInternal] = useState(false);
  const [state, setState] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  const send = () => start(async () => {
    const r = await postMessage(ticketId, text, internal);
    setState(r);
    if (r?.ok) { setText(""); router.refresh(); }
  });
  return (
    <div className="grid gap-2">
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3}
        placeholder={internal ? "Internal note, only the team sees this…" : resolved && !handler ? "Write to reopen this ticket…" : "Write a reply…"}
        className="w-full rounded-lg border border-control-line bg-control px-3 py-2 text-sm text-fg outline-none placeholder:text-placeholder focus:border-focus focus:ring-3 focus:ring-focus/20" />
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" onClick={send} disabled={pending || !text.trim()}>{internal ? "Save note" : resolved && !handler ? "Reopen with reply" : "Send reply"}</Button>
        {handler && (
          <label className="flex items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Internal note (hidden from the person)
          </label>
        )}
      </div>
      {state && <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice>}
    </div>
  );
}

export function HandlerControls({ ticketId, status, assigneeId, handlers }: {
  ticketId: string; status: TicketStatus; assigneeId: string | null; handlers: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [state, setState] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionState>) => start(async () => { setState(await fn()); router.refresh(); });
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select value={status} disabled={pending} aria-label="Status" onChange={(e) => run(() => setStatus(ticketId, e.target.value as TicketStatus))}>
          {(Object.keys(statusLabel) as TicketStatus[]).map((s) => <option key={s} value={s}>Status: {statusLabel[s]}</option>)}
        </Select>
        <Select value={assigneeId ?? ""} disabled={pending} aria-label="Assignee" onChange={(e) => run(() => assignTicket(ticketId, e.target.value))}>
          <option value="">Unassigned</option>
          {handlers.map((h) => <option key={h.id} value={h.id}>Assign: {h.name}</option>)}
        </Select>
      </div>
      {status !== "resolved" && <div><Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => setStatus(ticketId, "resolved"))}>Mark resolved</Button></div>}
      {state && !state.ok && <Notice tone="danger">{state.message}</Notice>}
    </div>
  );
}
