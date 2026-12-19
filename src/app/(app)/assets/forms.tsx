"use client";

import { useActionState, useState, useTransition } from "react";
import { Button, DateField, Field, Icon, Input, Notice, Select } from "@/components/ui";
import { kindLabel, statusLabel, type AssetStatus } from "@/lib/company";
import { acknowledgeAsset, addAsset, assignAsset, setAssetStatus, type ActionState } from "./actions";

export function AddAssetForm() {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionState, FormData>(async (p, f) => {
    const r = await addAsset(p, f);
    if (r?.ok) setOpen(false);
    return r;
  }, null);
  if (!open)
    return (
      <div className="flex items-center gap-3">
        {state?.ok && <Notice tone="success">{state.message}</Notice>}
        <Button onClick={() => setOpen(true)}><Icon name="plus" size={16} /> Add asset</Button>
      </div>
    );
  return (
    <form action={action} className="grid w-full max-w-xl gap-4 sm:grid-cols-2">
      <Field label="Asset tag"><Input name="tag" required placeholder="IDEO-LT-014" /></Field>
      <Field label="Type">
        <Select name="kind" defaultValue="laptop">
          {Object.entries(kindLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
      </Field>
      <Field label="Item"><Input name="name" required placeholder='MacBook Pro 14"' /></Field>
      <Field label="Serial number"><Input name="serial" /></Field>
      <Field label="Purchase date"><DateField name="purchased_on" /></Field>
      <div className="flex items-end gap-2">
        <Button disabled={pending}>{pending ? "Adding…" : "Add"}</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      {state && !state.ok && <div className="sm:col-span-2"><Notice tone="danger">{state.message}</Notice></div>}
    </form>
  );
}

export function RowControls({ id, status, assignee, people }: { id: string; status: AssetStatus; assignee: string | null; people: { id: string; name: string }[] }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const run = (p: Promise<ActionState>) => start(async () => setMsg((await p)?.ok === false ? "Failed" : ""));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={assignee ?? ""}
        disabled={pending}
        onChange={(e) => run(assignAsset(id, e.target.value))}
        className="w-44"
      >
        <option value="">Unassigned</option>
        {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </Select>
      {!assignee && (
        <Select
          value={status}
          disabled={pending}
          onChange={(e) => run(setAssetStatus(id, e.target.value as AssetStatus))}
          className="w-36"
        >
          {(["in_stock", "in_repair", "retired"] as AssetStatus[]).map((s) => <option key={s} value={s}>{statusLabel[s]}</option>)}
        </Select>
      )}
      {msg && <span className="text-xs text-danger">{msg}</span>}
    </div>
  );
}

export function AckButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return <Button size="sm" disabled={pending} onClick={() => start(() => void acknowledgeAsset(id))}>{pending ? "Saving…" : "Confirm received"}</Button>;
}
