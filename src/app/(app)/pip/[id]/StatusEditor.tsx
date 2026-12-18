"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Notice, Select } from "@/components/ui";
import { itemLabel, itemStatuses, itemTone, managerStatuses, statusLabel, statusTone, toneBox, type ItemStatus, type PipDeliverable, type PipGoal, type PipStatus } from "@/lib/pip";
import { updatePip, type ActionState } from "../actions";

const area =
  "w-full rounded-lg border border-control-line bg-control px-3 py-2 text-sm text-fg outline-none placeholder:text-placeholder hover:border-line-interactive focus:border-focus focus:ring-3 focus:ring-focus/20";

const itemColors = Object.fromEntries(itemStatuses.map((s) => [s, toneBox[itemTone[s]]]));
const statusColors = Object.fromEntries(managerStatuses.map((s) => [s, toneBox[statusTone[s]]]));

export function StatusEditor({ id, status, goals, deliverables, asEmployee = false }: { id: string; status: PipStatus; goals: PipGoal[]; deliverables: PipDeliverable[]; asEmployee?: boolean }) {
  const router = useRouter();
  const [overall, setOverall] = useState<PipStatus>(status);
  const [g, setG] = useState(Object.fromEntries(goals.map((x) => [x.id, x.status])) as Record<string, ItemStatus>);
  const [d, setD] = useState(Object.fromEntries(deliverables.map((x) => [x.id, x.status])) as Record<string, ItemStatus>);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<ActionState>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    const res = await updatePip({
      id, status: overall, note,
      goals: goals.map((x) => ({ id: x.id, status: g[x.id] })),
      deliverables: deliverables.map((x) => ({ id: x.id, status: d[x.id] })),
    });
    setMsg(res);
    setBusy(false);
    if (res?.ok) { setNote(""); router.refresh(); }
  }
  const itemSelect = (value: ItemStatus, set: (v: ItemStatus) => void) => (
    <Select value={value} onChange={(e) => set(e.target.value as ItemStatus)} colors={itemColors} className="w-40">
      {itemStatuses.map((s) => <option key={s} value={s}>{itemLabel[s]}</option>)}
    </Select>
  );
  return (
    <div className="grid gap-5">
      {!asEmployee && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-2xs font-semibold uppercase tracking-wider text-muted">Overall status</span>
          <Select value={overall} onChange={(e) => setOverall(e.target.value as PipStatus)} colors={statusColors} className="w-48">
            {managerStatuses.map((s) => <option key={s} value={s}>{statusLabel[s]}</option>)}
          </Select>
        </div>
      )}
      <div>
        <p className="mb-2 text-2xs font-semibold uppercase tracking-wider text-muted">Goals</p>
        {goals.map((x) => (
          <div key={x.id} className="flex items-center justify-between gap-3 border-t border-line-subtle py-2.5">
            <span className="text-sm font-medium text-fg">{x.text}</span>{itemSelect(g[x.id], (v) => setG({ ...g, [x.id]: v }))}
          </div>
        ))}
      </div>
      {deliverables.length > 0 && (
        <div>
          <p className="mb-2 text-2xs font-semibold uppercase tracking-wider text-muted">Deliverables</p>
          {deliverables.map((x) => (
            <div key={x.id} className="flex items-center justify-between gap-3 border-t border-line-subtle py-2.5">
              <div><p className="text-sm font-medium text-fg">{x.name}</p>{x.description && <p className="text-xs text-muted">{x.description}</p>}</div>
              {itemSelect(d[x.id], (v) => setD({ ...d, [x.id]: v }))}
            </div>
          ))}
        </div>
      )}
      <textarea className={area} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={asEmployee ? "Add a progress note (your manager can see it)" : "Add a check-in note (the employee can see it)"} />
      {msg && <Notice tone={msg.ok ? "success" : "danger"}>{msg.message}</Notice>}
      <div><Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : asEmployee ? "Save my progress" : "Save update"}</Button></div>
    </div>
  );
}
