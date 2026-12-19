"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, DateField, Field, Input, Notice, Select } from "@/components/ui";
import { CATEGORIES, RATING_AREAS, goalLabel, goalStatuses, ratingLabel, suggestionLabel, type Goal, type GoalStatus, type Suggestion } from "@/lib/performance";
import { addGoal, advanceCycle, approveGoals, createCycle, leadershipDecision, removeGoal, submitManager, submitSelf, updateGoal, type ActionState } from "./actions";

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
const Msg = ({ msg }: { msg: ActionState }) => (msg ? <Notice tone={msg.ok ? "success" : "danger"}>{msg.message}</Notice> : null);

export function Stars({ value, onChange, label }: { value: number; onChange?: (n: number) => void; label?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" role={onChange ? "radiogroup" : undefined} aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" disabled={!onChange} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => onChange?.(n)}
          className={`text-xl leading-none ${n <= value ? "text-warning" : "text-line-strong"} ${onChange ? "cursor-pointer hover:scale-110" : "cursor-default"}`}>★</button>
      ))}
    </span>
  );
}

export function CycleForm() {
  const { busy, msg, run } = useRun();
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  return (
    <form className="grid gap-3 sm:grid-cols-4 sm:items-end" onSubmit={(e) => { e.preventDefault(); void run(() => createCycle({ name, start, end }), () => setName("")); }}>
      <Field label="Cycle name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="H1 2027" /></Field>
      <Field label="Starts"><DateField value={start} onChange={(e) => setStart(e.target.value)} /></Field>
      <Field label="Ends"><DateField value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} /></Field>
      <Button disabled={busy}>{busy ? "Opening…" : "Open cycle"}</Button>
      <div className="sm:col-span-4"><Msg msg={msg} /></div>
    </form>
  );
}

export function AdvanceButton({ id, label }: { id: string; label: string }) {
  const { busy, msg, run } = useRun();
  return (
    <div className="flex flex-col items-end gap-2">
      <Button variant="secondary" size="sm" disabled={busy} onClick={() => { if (confirm(`Move this cycle to ${label}? Everyone is notified.`)) void run(() => advanceCycle(id)); }}>{busy ? "Moving…" : `Move to ${label}`}</Button>
      <Msg msg={msg} />
    </div>
  );
}

export function GoalAdd({ reviewId }: { reviewId: string }) {
  const { busy, msg, run } = useRun();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("delivery");
  const [weight, setWeight] = useState("25");
  const [kpi, setKpi] = useState(false);
  return (
    <form className="mt-3 grid gap-3 border-t border-line-subtle pt-4 sm:grid-cols-[1fr_9rem_6rem_auto] sm:items-end"
      onSubmit={(e) => { e.preventDefault(); void run(() => addGoal(reviewId, { title, category, weight: Number(weight), kpi }), () => setTitle("")); }}>
      <Field label="New goal"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="One measurable outcome" /></Field>
      <Field label="Type"><Select value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Weight %"><Input type="number" min={0} max={100} value={weight} onChange={(e) => setWeight(e.target.value)} /></Field>
      <Button disabled={busy}>{busy ? "Adding…" : "Add goal"}</Button>
      <label className="flex items-center gap-2 text-xs text-fg-secondary sm:col-span-4"><input type="checkbox" checked={kpi} onChange={(e) => setKpi(e.target.checked)} /> Tag as a KPI</label>
      <div className="sm:col-span-4"><Msg msg={msg} /></div>
    </form>
  );
}

export function GoalControls({ goal, mine, manager, locked, structure }: { goal: Goal; mine: boolean; manager: boolean; locked: boolean; structure: boolean }) {
  const { busy, msg, run } = useRun();
  const [progress, setProgress] = useState(String(goal.progress));
  const [note, setNote] = useState(goal.manager_note);
  return (
    <div className="mt-3 grid gap-2">
      {mine && !locked && (
        <div className="flex flex-wrap items-center gap-2">
          <Input type="number" min={0} max={100} className="!w-20" value={progress} onChange={(e) => setProgress(e.target.value)} aria-label="Progress %" />
          <span className="text-xs text-muted">%</span>
          <Select className="!w-36" value={goal.status} onChange={(e) => void run(() => updateGoal(goal.id, { status: e.target.value as GoalStatus }))} aria-label="Status">
            {goalStatuses.map((s) => <option key={s} value={s}>{goalLabel[s]}</option>)}
          </Select>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(() => updateGoal(goal.id, { progress: Number(progress) }))}>Update progress</Button>
        </div>
      )}
      {manager && !locked && !structure && (
        <div className="flex gap-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Check-in note for this goal" />
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(() => updateGoal(goal.id, { note }))}>Save note</Button>
        </div>
      )}
      {structure && <div><Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => removeGoal(goal.id))}>Remove goal</Button></div>}
      <Msg msg={msg} />
    </div>
  );
}

export function ApproveGoals({ id }: { id: string }) {
  const { busy, msg, run } = useRun();
  return (
    <div className="flex flex-col items-start gap-2">
      <Button disabled={busy} onClick={() => void run(() => approveGoals(id))}>{busy ? "Approving…" : "Approve goals"}</Button>
      <Msg msg={msg} />
    </div>
  );
}

export function SelfForm({ id, rating, comment }: { id: string; rating: number | null; comment: string }) {
  const { busy, msg, run } = useRun();
  const [r, setR] = useState(rating ?? 0);
  const [c, setC] = useState(comment);
  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void run(() => submitSelf(id, { rating: r, comment: c })); }}>
      <div className="flex items-center gap-3"><Stars value={r} onChange={setR} label="Self rating" /><span className="text-sm text-muted">{r ? ratingLabel[r] : "Pick a rating"}</span></div>
      <textarea className={area} rows={4} value={c} onChange={(e) => setC(e.target.value)} placeholder="What went well, and where do you want to grow?" />
      <div className="flex items-center gap-3"><Button disabled={busy || !r}>{busy ? "Saving…" : "Save self review"}</Button></div>
      <Msg msg={msg} />
    </form>
  );
}

export function ManagerForm({ id, ratings, overall, comment, suggestion }: { id: string; ratings: Record<string, number>; overall: number | null; comment: string; suggestion: Suggestion }) {
  const { busy, msg, run } = useRun();
  const [rs, setRs] = useState<Record<string, number>>(ratings);
  const [o, setO] = useState(overall ?? 0);
  const [c, setC] = useState(comment);
  const [s, setS] = useState<Suggestion>(suggestion);
  const avg = () => { const v = RATING_AREAS.map(([k]) => rs[k]).filter(Boolean); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0; };
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void run(() => submitManager(id, { ratings: rs, overall: o, comment: c, suggestion: s })); }}>
      <div className="grid gap-2">
        {RATING_AREAS.map(([k, l]) => (
          <div key={k} className="flex items-center justify-between gap-3"><span className="text-sm text-fg">{l}</span><Stars value={rs[k] ?? 0} onChange={(n) => { const next = { ...rs, [k]: n }; setRs(next); if (!o) setO(Math.round(Object.values(next).reduce((a, b) => a + b, 0) / Object.values(next).length)); }} label={l} /></div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-line-subtle pt-3">
        <span className="text-sm font-medium text-fg">Overall rating {avg() ? <span className="text-xs font-normal text-muted">(average {avg()})</span> : null}</span>
        <span className="flex items-center gap-2"><Stars value={o} onChange={setO} label="Overall" /><span className="text-xs text-muted">{o ? ratingLabel[o] : ""}</span></span>
      </div>
      <Field label="Overall feedback (the employee sees this after leadership approves)"><textarea className={area} rows={4} value={c} onChange={(e) => setC(e.target.value)} placeholder="Strengths, gaps and what to focus on next." /></Field>
      <Field label="Suggestion for leadership (the employee does not see this)">
        <Select value={s} onChange={(e) => setS(e.target.value as Suggestion)}>{(Object.keys(suggestionLabel) as Suggestion[]).map((k) => <option key={k} value={k}>{suggestionLabel[k]}</option>)}</Select>
      </Field>
      <div><Button disabled={busy}>{busy ? "Sending…" : "Submit to leadership"}</Button></div>
      <Msg msg={msg} />
    </form>
  );
}

export function LeadershipForm({ id }: { id: string }) {
  const { busy, msg, run } = useRun();
  const [note, setNote] = useState("");
  return (
    <div className="grid gap-3">
      <textarea className={area} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (required if you send it back)" />
      <div className="flex gap-2">
        <Button disabled={busy} onClick={() => void run(() => leadershipDecision(id, true, note))}>Approve rating</Button>
        <Button variant="secondary" disabled={busy} onClick={() => void run(() => leadershipDecision(id, false, note))}>Send back to manager</Button>
      </div>
      <Msg msg={msg} />
    </div>
  );
}
