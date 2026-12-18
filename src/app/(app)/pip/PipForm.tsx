"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, DateField, Field, Input, Notice, Select } from "@/components/ui";
import { WEEKDAYS, checkInLabel, checkIns, type CheckIn } from "@/lib/pip";
import { createPip, type ActionState } from "./actions";

const area =
  "w-full rounded-lg border border-control-line bg-control px-3 py-2 text-sm text-fg outline-none placeholder:text-placeholder hover:border-line-interactive focus:border-focus focus:ring-3 focus:ring-focus/20";
type Del = { name: string; description: string; due: string };

export function PipForm({ reports, today }: { reports: { id: string; name: string }[]; today: string }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [employeeId, setEmployee] = useState(reports[0]?.id ?? "");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState("");
  const [checkIn, setCheckIn] = useState<CheckIn>("weekly");
  const [days, setDays] = useState<number[]>([1, 3, 5]);
  const [reason, setReason] = useState("");
  const [goals, setGoals] = useState<string[]>([""]);
  const [dels, setDels] = useState<Del[]>([{ name: "", description: "", due: "" }]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<ActionState>(null);

  async function submit(draft: boolean) {
    setBusy(true);
    setMsg(null);
    const res = await createPip({ title, employeeId, startDate: start, endDate: end, checkIn, checkInDays: days, reason, goals, deliverables: dels, draft });
    setMsg(res);
    setBusy(false);
    if (res?.ok && res.id) router.push(`/pip/${res.id}`);
  }
  const removeBtn = "text-xs text-muted hover:text-fg";

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(false); }} className="grid gap-6">
      <Field label="PIP title"><Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="For example, UX research skill plan" required /></Field>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Employee">
          <Select value={employeeId} onChange={(e) => setEmployee(e.target.value)} required>
            {reports.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
        <Field label="Start date"><DateField value={start} onChange={(e) => setStart(e.target.value)} required /></Field>
        <Field label="End date"><DateField value={end} min={start} onChange={(e) => setEnd(e.target.value)} required /></Field>
        <Field label="Check-in every">
          <Select value={checkIn} onChange={(e) => setCheckIn(e.target.value as CheckIn)}>
            {checkIns.map((c) => <option key={c} value={c}>{checkInLabel[c]}</option>)}
          </Select>
        </Field>
      </div>
      {checkIn === "custom" && (
        <div>
          <span className="mb-1.5 block text-sm font-medium text-fg">Check-in days</span>
          <div className="flex flex-wrap gap-2">
            {WEEKDAYS.map(([n, label]) => {
              const on = days.includes(n);
              return (
                <button key={n} type="button" aria-pressed={on} onClick={() => setDays(on ? days.filter((d) => d !== n) : [...days, n])}
                  className={`rounded-full border px-3.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-focus ${on ? "border-primary bg-primary-light font-semibold text-brand-fg" : "border-line text-fg-secondary hover:bg-hover"}`}>
                  {label}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-xs text-muted">For example Mon, Wed, Fri for every alternate day. Weekends are week-offs, so only Monday to Friday.</p>
        </div>
      )}
      <Field label="Reason / focus area">
        <textarea className={area} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What is this PIP about?" />
      </Field>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="grid content-start gap-3">
          <h2 className="text-2xs font-semibold uppercase tracking-wider text-muted">Goals</h2>
          {goals.map((g, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input value={g} onChange={(e) => setGoals(goals.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`Goal ${i + 1}`} required={i === 0} />
              {goals.length > 1 && <button type="button" className={removeBtn} onClick={() => setGoals(goals.filter((_, j) => j !== i))}>Remove</button>}
            </div>
          ))}
          <button type="button" onClick={() => setGoals([...goals, ""])} className="rounded-lg border border-dashed border-primary px-3 py-2 text-sm font-medium text-brand-fg hover:bg-hover">+ Add goal</button>
        </section>

        <section className="grid content-start gap-3">
          <h2 className="text-2xs font-semibold uppercase tracking-wider text-muted">Deliverables</h2>
          {dels.map((d, i) => (
            <div key={i} className="grid gap-2 rounded-xl border border-line-subtle bg-surface p-3">
              <div className="flex items-center gap-2">
                <Input value={d.name} onChange={(e) => setDels(dels.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder={`Deliverable ${i + 1} name`} />
                {dels.length > 1 && <button type="button" className={removeBtn} onClick={() => setDels(dels.filter((_, j) => j !== i))}>Remove</button>}
              </div>
              <textarea className={area} rows={2} value={d.description} onChange={(e) => setDels(dels.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} placeholder="Describe the deliverable" />
              <DateField value={d.due} min={start} onChange={(e) => setDels(dels.map((x, j) => (j === i ? { ...x, due: e.target.value } : x)))} />
            </div>
          ))}
          <button type="button" onClick={() => setDels([...dels, { name: "", description: "", due: "" }])} className="rounded-lg border border-dashed border-primary px-3 py-2 text-sm font-medium text-brand-fg hover:bg-hover">+ Add deliverable (name and description)</button>
        </section>
      </div>

      <p className="text-xs text-muted">The employee gets an in-app alert and an email when you create the PIP. Start dates in the past are fine for plans already under way.</p>
      {msg && <Notice tone={msg.ok ? "success" : "danger"}>{msg.message}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || reports.length === 0}>{busy ? "Saving…" : "Create and notify employee"}</Button>
        <Button type="button" variant="secondary" disabled={busy || reports.length === 0} onClick={() => void submit(true)}>Save draft</Button>
      </div>
    </form>
  );
}
