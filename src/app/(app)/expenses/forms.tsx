"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Checkbox, DateField, Field, Input, Notice, Select } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import {
  ALLOWED, CATEGORIES, FILE_HINT, MAX_BYTES, RECEIPT_OVER, WINDOW_DAYS, categoryLabel, inr,
  type ExpenseCategory,
} from "@/lib/expenses";
import { addDays } from "@/lib/workday";
import { deleteClaim, payClaims, reviewClaim, saveClaim, setLimit, type ActionState, type ItemInput } from "./actions";

function Status({ state }: { state: ActionState }) {
  return state ? <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice> : null;
}

type Draft = {
  key: string;
  spent_on: string;
  category: ExpenseCategory;
  amount: string;
  project_id: string;
  billable: boolean;
  notes: string;
  receipt: { path: string; name: string } | null;
  file: File | null;
};
export type InitialItem = Omit<Draft, "key" | "file" | "amount"> & { amount: number };
export type ProjectOpt = { id: string; name: string };

const blank = (today: string): Draft => ({
  key: crypto.randomUUID(), spent_on: today, category: "travel", amount: "", project_id: "", billable: false, notes: "", receipt: null, file: null,
});

async function uploadReceipt(userId: string, claimId: string, file: File) {
  if (!ALLOWED.includes(file.type)) throw new Error("Receipts must be a PDF, JPG or PNG file.");
  if (file.size > MAX_BYTES) throw new Error("A receipt is over 5 MB.");
  const safe = file.name.replace(/[^\w.\-]+/g, "_");
  const path = `${userId}/${claimId}/${crypto.randomUUID()}-${safe}`;
  const { error } = await createClient().storage.from("expenses").upload(path, file, { contentType: file.type });
  if (error) throw new Error(error.message);
  return { path, name: file.name };
}

/** Create or edit a claim: one or more expenses, each with its own receipt. */
export function ClaimForm({
  userId, claimId, today, projects, initialTitle, initialItems, limits, used, note,
}: {
  userId: string;
  claimId: string;
  today: string;
  projects: ProjectOpt[];
  initialTitle: string;
  initialItems: InitialItem[];
  /** Monthly limit per category (null = none) and what I already claimed this month. */
  limits: Partial<Record<ExpenseCategory, number | null>>;
  used: Partial<Record<ExpenseCategory, number>>;
  /** Why it was sent back, when editing a claim that needs changes. */
  note?: string;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(initialTitle);
  const [items, setItems] = useState<Draft[]>(
    initialItems.length
      ? initialItems.map((i) => ({ ...i, key: crypto.randomUUID(), amount: String(i.amount), file: null }))
      : [blank(today)],
  );
  const [state, setState] = useState<ActionState>(null);
  const [busy, setBusy] = useState(false);
  const oldest = addDays(today, -WINDOW_DAYS);
  const set = (key: string, patch: Partial<Draft>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const total = items.reduce((s, i) => s + (Number(i.amount) || 0), 0);

  const warnings = CATEGORIES.flatMap((c) => {
    const lim = limits[c];
    if (lim == null) return [];
    const mine = items.filter((i) => i.category === c).reduce((s, i) => s + (Number(i.amount) || 0), 0);
    const sofar = (used[c] ?? 0) + mine;
    return mine > 0 && sofar > lim ? [`${categoryLabel[c]}: ${inr(sofar)} against a monthly limit of ${inr(lim)}. Your manager will see this.`] : [];
  });

  async function save(submit: boolean) {
    setBusy(true);
    setState(null);
    try {
      const out: ItemInput[] = [];
      for (const [n, it] of items.entries()) {
        let receipt = it.receipt;
        if (it.file) receipt = await uploadReceipt(userId, claimId, it.file);
        const amount = Number(it.amount);
        if (submit && amount > RECEIPT_OVER && !receipt) throw new Error(`Expense ${n + 1}: add a receipt (needed above ${inr(RECEIPT_OVER)}).`);
        out.push({ spent_on: it.spent_on, category: it.category, amount, project_id: it.project_id || null, billable: it.billable, notes: it.notes, receipt });
      }
      const res = await saveClaim({ id: claimId, title, items: out, submit });
      setState(res);
      if (res?.ok) router.push(submit ? "/expenses" : `/expenses/${claimId}`);
    } catch (e) {
      setState({ ok: false, message: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-4">
      {note && <Notice tone="danger">Sent back: {note}</Notice>}
      <div className="rounded-xl border border-line-subtle bg-surface p-5 shadow-meld-sm">
        <Field label="Claim title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Client visit to Acme, 19 Dec" maxLength={120} />
        </Field>
      </div>

      {items.map((it, n) => (
        <div key={it.key} className="space-y-4 rounded-xl border border-line-subtle bg-surface p-5 shadow-meld-sm">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-fg">Expense {n + 1}</span>
            {items.length > 1 && (
              <Button type="button" size="sm" variant="ghost" onClick={() => setItems((xs) => xs.filter((x) => x.key !== it.key))}>
                Remove
              </Button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Date of expense">
              <DateField value={it.spent_on} min={oldest} max={today} onChange={(e) => set(it.key, { spent_on: e.target.value })} />
            </Field>
            <Field label="Category">
              <Select value={it.category} onChange={(e) => set(it.key, { category: e.target.value as ExpenseCategory })}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {categoryLabel[c]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Amount (₹)">
              <Input inputMode="decimal" value={it.amount} onChange={(e) => set(it.key, { amount: e.target.value.replace(/[^\d.]/g, "") })} placeholder="1,240" />
            </Field>
          </div>
          <div className="grid items-end gap-3 sm:grid-cols-2">
            <Field label="Project (optional)">
              <Select value={it.project_id} onChange={(e) => set(it.key, { project_id: e.target.value, billable: e.target.value ? it.billable : false })}>
                <option value="">No project</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="pb-2">
              <Checkbox checked={it.billable} disabled={!it.project_id} onChange={(e) => set(it.key, { billable: e.target.checked })} label="Billable to the client" />
            </div>
          </div>
          <Field label="Notes (optional)">
            <Input value={it.notes} onChange={(e) => set(it.key, { notes: e.target.value })} placeholder="What it was for" />
          </Field>
          <Field label={`Receipt${Number(it.amount) > RECEIPT_OVER ? " (needed)" : ""}`} hint={FILE_HINT}>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                className="text-sm text-fg-secondary file:mr-3 file:rounded-lg file:border file:border-line-strong file:bg-surface file:px-3 file:py-1.5 file:text-sm file:text-fg"
                onChange={(e) => set(it.key, { file: e.target.files?.[0] ?? null })}
              />
              {!it.file && it.receipt && <span className="text-xs text-muted">Current: {it.receipt.name}</span>}
            </div>
          </Field>
        </div>
      ))}

      <Button type="button" variant="secondary" size="sm" onClick={() => setItems((xs) => [...xs, blank(today)])}>
        + Add another expense
      </Button>

      <p className="rounded-xl bg-primary-light px-4 py-3 text-sm text-fg">
        A receipt is needed for any expense above {inr(RECEIPT_OVER)}. Claim within {WINDOW_DAYS} days of the expense.
      </p>
      {warnings.map((w) => (
        <p key={w} className="rounded-xl bg-warning/15 px-4 py-3 text-sm text-fg">{w}</p>
      ))}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-muted">
          {items.length} expense{items.length === 1 ? "" : "s"} · total <b className="text-fg">{inr(total)}</b>
        </span>
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={() => save(false)}>Save draft</Button>
          <Button type="button" disabled={busy} onClick={() => save(true)}>{busy ? "Saving…" : "Submit for approval"}</Button>
        </div>
      </div>
      <Status state={state} />
    </div>
  );
}

export function DeleteDraftButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState<ActionState>(null);
  return (
    <div className="flex items-center gap-3">
      <Button variant="ghost" size="sm" disabled={pending} onClick={() => start(async () => { const r = await deleteClaim(id); setState(r); if (r?.ok) router.push("/expenses"); })}>
        {pending ? "Deleting…" : "Delete draft"}
      </Button>
      <Status state={state} />
    </div>
  );
}

/** Approve, send back or reject, with a comment. */
export function ReviewPanel({ id }: { id: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [state, setState] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  const go = (a: "approve" | "changes" | "reject") =>
    start(async () => {
      const r = await reviewClaim(id, a, note);
      setState(r);
      if (r?.ok) router.push("/expenses?tab=review");
    });
  return (
    <div className="space-y-3">
      <Field label="Comment (needed to send back or reject)">
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional when approving" />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={pending} onClick={() => go("approve")}>Approve</Button>
        <Button variant="secondary" disabled={pending} onClick={() => go("changes")}>Send back</Button>
        <Button variant="secondary" disabled={pending} onClick={() => go("reject")}>Reject</Button>
      </div>
      <Status state={state} />
    </div>
  );
}

export type PayRow = { id: string; person: string; title: string; total: number; bank: string };

/** HR picks approved claims and marks them paid. */
export function PayPanel({ rows, today }: { rows: PayRow[]; today: string }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [paidOn, setPaidOn] = useState(today);
  const [ref, setRef] = useState("");
  const [state, setState] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const sum = rows.filter((r) => picked.has(r.id)).reduce((s, r) => s + r.total, 0);
  const people = new Set(rows.filter((r) => picked.has(r.id)).map((r) => r.person)).size;
  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl border border-line-subtle bg-surface shadow-meld-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line-subtle text-2xs uppercase tracking-wide text-muted">
            <tr>
              <th className="w-10 p-3">
                <input type="checkbox" aria-label="Select all" checked={picked.size === rows.length && rows.length > 0} onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} />
              </th>
              <th className="p-3">Person</th>
              <th className="p-3">Claim</th>
              <th className="p-3">Bank</th>
              <th className="p-3 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line-subtle last:border-0">
                <td className="p-3"><input type="checkbox" aria-label={`Select ${r.title}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} /></td>
                <td className="p-3 text-fg">{r.person}</td>
                <td className="p-3"><a className="text-link hover:underline" href={`/expenses/${r.id}`}>{r.title}</a></td>
                <td className="p-3 text-muted">{r.bank}</td>
                <td className="p-3 text-right text-fg">{inr(r.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line-subtle bg-surface p-4 shadow-meld-sm">
        <div className="mr-auto text-sm text-muted">
          {picked.size} claim{picked.size === 1 ? "" : "s"} · {people} {people === 1 ? "person" : "people"} · <b className="text-fg">{inr(sum)}</b>
        </div>
        <Field label="Paid on"><DateField value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} /></Field>
        <Field label="Bank reference (UTR)"><Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Optional" /></Field>
        <Button disabled={pending || picked.size === 0} onClick={() => start(async () => { const r = await payClaims([...picked], paidOn, ref); setState(r); if (r?.ok) { setPicked(new Set()); router.refresh(); } })}>
          {pending ? "Saving…" : "Mark as paid"}
        </Button>
      </div>
      <Status state={state} />
    </div>
  );
}

/** HR sets an optional monthly limit per category. */
export function LimitsForm({ limits }: { limits: Partial<Record<ExpenseCategory, number | null>> }) {
  const [vals, setVals] = useState<Record<string, string>>(Object.fromEntries(CATEGORIES.map((c) => [c, limits[c] == null ? "" : String(limits[c])])));
  const [state, setState] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {CATEGORIES.map((c) => (
          <Field key={c} label={categoryLabel[c]}>
            <div className="flex gap-2">
              <Input inputMode="decimal" value={vals[c]} placeholder="No limit" onChange={(e) => setVals((v) => ({ ...v, [c]: e.target.value.replace(/[^\d.]/g, "") }))} />
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => start(async () => setState(await setLimit(c, vals[c] === "" ? null : Number(vals[c]))))}>Save</Button>
            </div>
          </Field>
        ))}
      </div>
      <Status state={state} />
    </div>
  );
}
