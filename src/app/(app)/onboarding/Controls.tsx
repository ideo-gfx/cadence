"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { Badge, Button, DateField, Input, Notice, Select, cx } from "@/components/ui";
import { AUTO_KEYS, OWNERS, dueLabel, ownerLabel, type ChecklistKind, type ChecklistTask, type TaskOwner } from "@/lib/checklist-meta";
import { addTask, deleteTemplateTask, saveTemplateTask, startFor, toggleTask, type ActionState } from "./actions";

const Status = ({ state }: { state: ActionState }) => (state ? <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice> : null);

/** One checklist step: a tickbox (when you may tick it), title, owner and due date. */
export function TaskRow({ task, mayTick, today, showOwner = true }: { task: ChecklistTask; mayTick: boolean; today: string; showOwner?: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  const done = !!task.done_at;
  const overdue = !done && task.due_on < today;
  return (
    <div className="flex items-center gap-3 border-b border-line-subtle py-3 last:border-b-0">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={task.title}
        disabled={!mayTick || pending}
        onClick={() =>
          start(async () => {
            const r = await toggleTask(task.id, !done);
            setErr(r?.ok ? "" : (r?.message ?? ""));
          })
        }
        className={cx(
          "grid size-5 shrink-0 place-items-center rounded-md border-[1.5px] text-xs text-white outline-none focus-visible:ring-2 focus-visible:ring-focus",
          done ? (task.done_auto ? "border-info bg-info" : "border-success bg-success") : "border-line bg-transparent",
          mayTick ? "cursor-pointer" : "cursor-default",
          pending && "opacity-60",
        )}
      >
        {done ? "✓" : ""}
      </button>
      <div className="min-w-0 flex-1">
        <div className={cx("text-md font-medium", done && "text-muted line-through")}>{task.title}</div>
        {(task.detail || err) && <div className={cx("text-xs", err ? "text-danger" : "text-muted")}>{err || task.detail}</div>}
      </div>
      {task.auto_key && <Badge tone="info">Auto</Badge>}
      {showOwner && <Badge>{ownerLabel[task.owner]}</Badge>}
      <span className={cx("w-16 shrink-0 text-right text-xs", overdue ? "font-medium text-danger" : "text-muted")}>{overdue ? "Overdue" : dueLabel(task.due_on)}</span>
    </div>
  );
}

export function AddTaskForm({ checklistId, defaultDue }: { checklistId: string; defaultDue: string }) {
  const [state, action, pending] = useActionState(addTask, null);
  return (
    <form action={action} className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_10rem_auto]">
      <input type="hidden" name="checklist_id" value={checklistId} />
      <Input name="title" placeholder="Add a task for this person only" required />
      <Select name="owner" defaultValue="hr">
        {OWNERS.map((o) => <option key={o} value={o}>{ownerLabel[o]}</option>)}
      </Select>
      <DateField name="due_on" defaultValue={defaultDue} required />
      <Button type="submit" variant="secondary" disabled={pending}>Add</Button>
      <div className="sm:col-span-4"><Status state={state} /></div>
    </form>
  );
}

/** Starts a checklist by hand for someone who has a date set but no checklist yet. */
export function StartForm({ people }: { people: { id: string; name: string; kind: ChecklistKind }[] }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  if (people.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={value} onChange={(e) => setValue(e.target.value)} className="w-64">
        <option value="">Start a checklist for…</option>
        {people.map((p) => <option key={p.id + p.kind} value={`${p.id}|${p.kind}`}>{p.name} ({p.kind === "onboarding" ? "joining" : "leaving"})</option>)}
      </Select>
      <Button
        disabled={!value || pending}
        onClick={() =>
          start(async () => {
            const [id, kind] = value.split("|");
            const r = await startFor(id, kind as ChecklistKind);
            setMsg(r);
            if (r.ok && r.id) router.push(`/onboarding/${r.id}`);
          })
        }
      >
        Start
      </Button>
      {msg && !msg.ok && <span className="text-sm text-danger">{msg.message}</span>}
    </div>
  );
}

type Tpl = { id: string; kind: ChecklistKind; title: string; detail: string; phase: string; owner: TaskOwner; due_offset: number; auto_key: string | null };

/** One editable template row. A blank id adds a new step. */
export function TemplateForm({ kind, task, onDone }: { kind: ChecklistKind; task?: Tpl; onDone?: () => void }) {
  const [state, action, pending] = useActionState(async (p: ActionState, f: FormData) => {
    const r = await saveTemplateTask(p, f);
    if (r?.ok) onDone?.();
    return r;
  }, null);
  const anchor = kind === "onboarding" ? "joining date" : "last working day";
  return (
    <form action={action} className="grid gap-2 py-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_8rem_7rem_auto]">
      <input type="hidden" name="id" value={task?.id ?? ""} />
      <input type="hidden" name="kind" value={kind} />
      <Input name="title" defaultValue={task?.title} placeholder="Task" required aria-label="Task" />
      <Input name="phase" defaultValue={task?.phase} placeholder="Phase, e.g. Day 1" required aria-label="Phase" />
      <Select name="owner" defaultValue={task?.owner === "system" ? "hr" : (task?.owner ?? "hr")} disabled={task?.owner === "system"} aria-label="Owner">
        {OWNERS.map((o) => <option key={o} value={o}>{ownerLabel[o]}</option>)}
      </Select>
      <Input name="due_offset" type="number" defaultValue={task?.due_offset ?? 0} aria-label={`Days from ${anchor}`} title={`Days from the ${anchor}. Negative is before.`} required />
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>{task ? "Save" : "Add"}</Button>
        {task && <DeleteTemplate id={task.id} />}
      </div>
      <Input name="detail" defaultValue={task?.detail} placeholder="Short note (optional)" aria-label="Note" className="lg:col-span-4" />
      <div className="flex items-center text-xs text-muted">{task?.auto_key ? <Badge tone="info">Auto: {AUTO_KEYS[task.auto_key] ?? task.auto_key}</Badge> : "Manual"}</div>
      <div className="lg:col-span-5"><Status state={state} /></div>
    </form>
  );
}

function DeleteTemplate({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => confirm("Remove this step from the template? Existing checklists keep it.") && start(async () => void (await deleteTemplateTask(id)))}>
      Remove
    </Button>
  );
}
