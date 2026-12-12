"use client";

import { useActionState, useState, useTransition } from "react";
import { Button, Field, Input, Notice, Select } from "@/components/ui";
import { BANKS } from "@/lib/banks";
import { kindLabel, type Bank } from "@/lib/payroll";
import { BankLogo } from "./BankLogo";
import { addPayItem, generateMonth, markDisbursed, removePayItem, saveBank, setLopDays, type ActionState } from "./actions";

function Status({ state }: { state: ActionState }) {
  return state ? <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice> : null;
}

export function BankForm({ userId, bank, holder }: { userId: string; bank: Bank | null; holder: string }) {
  const [state, action, pending] = useActionState(saveBank.bind(null, userId), null);
  const [name, setName] = useState(bank?.bank_name ?? "");
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <div className="flex items-end gap-3 sm:col-span-2">
        <BankLogo name={name} />
        <Field label="Bank" className="flex-1">
          <Select name="bank_name" value={name} onChange={(e) => setName(e.target.value)} required>
            <option value="">Choose a bank</option>
            <optgroup label="Public sector">
              {BANKS.filter((b) => b.kind === "Public").map((b) => <option key={b.name}>{b.name}</option>)}
            </optgroup>
            <optgroup label="Private sector">
              {BANKS.filter((b) => b.kind === "Private").map((b) => <option key={b.name}>{b.name}</option>)}
            </optgroup>
          </Select>
        </Field>
      </div>
      <Field label="Account holder"><Input name="account_holder" defaultValue={bank?.account_holder || holder} /></Field>
      <Field label="Account number"><Input name="account_number" defaultValue={bank?.account_number} inputMode="numeric" required /></Field>
      <Field label="IFSC code"><Input name="ifsc" defaultValue={bank?.ifsc} placeholder="HDFC0001234" className="uppercase" required /></Field>
      <Field label="Branch"><Input name="branch" defaultValue={bank?.branch} /></Field>
      <Field label="Account type">
        <Select name="account_type" defaultValue={bank?.account_type ?? "Savings"}>
          <option>Savings</option>
          <option>Current</option>
          <option>Salary</option>
        </Select>
      </Field>
      <div className="flex items-end"><Button type="submit" fullWidth disabled={pending}>{pending ? "Saving…" : "Save bank details"}</Button></div>
      <div className="sm:col-span-2"><Status state={state} /></div>
    </form>
  );
}

export function PayItemForm({ userId }: { userId: string }) {
  const [state, action, pending] = useActionState(addPayItem.bind(null, userId), null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[10rem_1fr_11rem_auto] sm:items-end">
      <Field label="Type">
        <Select name="kind" defaultValue="earning">
          {(Object.keys(kindLabel) as (keyof typeof kindLabel)[]).map((k) => <option key={k} value={k}>{kindLabel[k]}</option>)}
        </Select>
      </Field>
      <Field label="Name"><Input name="name" placeholder="Basic, HRA, PF…" required /></Field>
      <Field label="Yearly amount (₹)"><Input name="annual_amount" inputMode="decimal" required /></Field>
      <Button type="submit" disabled={pending}>{pending ? "Adding…" : "Add line"}</Button>
      <div className="sm:col-span-4"><Status state={state} /></div>
    </form>
  );
}

export function RemoveItemButton({ id, userId }: { id: string; userId: string }) {
  const [pending, start] = useTransition();
  return (
    <Button variant="ghost" size="sm" disabled={pending} onClick={() => start(async () => void (await removePayItem(id, userId)))}>
      Remove
    </Button>
  );
}

/** Month actions for the whole team: generate drafts, mark everything disbursed. */
export function MonthActions({ month, drafts, total }: { month: string; drafts: number; total: number }) {
  const [state, setState] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex gap-2">
        <Button variant="secondary" disabled={pending} onClick={() => start(async () => setState(await generateMonth(month)))}>
          {total ? "Refresh drafts" : "Generate payslips"}
        </Button>
        <Button disabled={pending || drafts === 0} onClick={() => start(async () => setState(await markDisbursed(month)))}>
          Mark all disbursed{drafts ? ` (${drafts})` : ""}
        </Button>
      </div>
      <Status state={state} />
    </div>
  );
}

export function RowDisburse({ month, userId }: { month: string; userId: string }) {
  const [pending, start] = useTransition();
  return (
    <Button variant="secondary" size="sm" disabled={pending} onClick={() => start(async () => void (await markDisbursed(month, userId)))}>
      Mark disbursed
    </Button>
  );
}

export function LopEditor({ slipId, userId, lop }: { slipId: string; userId: string; lop: number }) {
  const [state, setState] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  const [v, setV] = useState(String(lop));
  return (
    <div className="flex items-center gap-2">
      <Input value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" className="h-8 w-20" aria-label="Loss of pay days" />
      <Button variant="secondary" size="sm" disabled={pending} onClick={() => start(async () => setState(await setLopDays(slipId, userId, Number(v))))}>
        Update
      </Button>
      {state && !state.ok && <span className="text-xs text-danger">{state.message}</span>}
    </div>
  );
}
