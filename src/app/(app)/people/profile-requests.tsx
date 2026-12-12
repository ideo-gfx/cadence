"use client";

import { useState, useTransition } from "react";
import { Badge, Button, Card, Input, Notice } from "@/components/ui";
import { reviewProfileChange } from "../settings/actions";

export type PendingChange = {
  id: string;
  person: string;
  current: { name: string; code: string; designation: string };
  full_name: string | null;
  employee_code: string | null;
  designation: string | null;
};

function Row({ r }: { r: PendingChange }) {
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (approve: boolean) =>
    start(async () => {
      const res = await reviewProfileChange(r.id, approve, note);
      setMsg({ ok: res.ok, text: res.message });
    });
  const lines = [
    r.full_name != null && ["Name", r.current.name, r.full_name],
    r.employee_code != null && ["Employee ID", r.current.code, r.employee_code],
    r.designation != null && ["Designation", r.current.designation, r.designation],
  ].filter(Boolean) as string[][];
  return (
    <li className="py-3">
      <p className="text-sm font-medium text-fg">{r.person}</p>
      <ul className="mt-1 space-y-0.5 text-sm text-fg-secondary">
        {lines.map(([k, from, to]) => (
          <li key={k}>
            {k}: <span className="text-muted">{from || "(blank)"}</span> → <span className="text-fg">{to || "(blank)"}</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Reason (needed to decline)"
          className="w-64"
          aria-label="Reason"
        />
        <Button size="sm" disabled={pending} onClick={() => run(true)}>
          Approve
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(false)}>
          Decline
        </Button>
        {msg && <Notice tone={msg.ok ? "success" : "danger"}>{msg.text}</Notice>}
      </div>
    </li>
  );
}

export function ProfileRequests({ requests }: { requests: PendingChange[] }) {
  if (requests.length === 0) return null;
  return (
    <Card className="mb-6 p-5">
      <div className="flex items-center gap-2">
        <h2 className="text-md font-semibold text-fg">Profile changes waiting for you</h2>
        <Badge tone="primary">{requests.length}</Badge>
      </div>
      <ul className="mt-2 divide-y divide-line-subtle">
        {requests.map((r) => (
          <Row key={r.id} r={r} />
        ))}
      </ul>
    </Card>
  );
}
