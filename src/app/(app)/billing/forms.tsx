"use client";

import { useActionState, useState } from "react";
import { Button, Input, Notice, Select } from "@/components/ui";
import { addClient, saveBillingTerms, type ActionState } from "./actions";

function Status({ state }: { state: ActionState }) {
  if (!state) return null;
  return <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice>;
}

export type ClientOpt = { id: string; name: string };
export type Terms = {
  project_id: string;
  client_id: string | null;
  billing_type: string;
  budget_hours: number | null;
  budget_amount: number | null;
  rate: number | null;
  starts_on: string | null;
  ends_on: string | null;
};

export function AddClientForm() {
  const [state, action, pending] = useActionState(addClient, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <Input name="name" required placeholder="Client name" aria-label="Client name" className="sm:max-w-sm" />
      <Button disabled={pending}>{pending ? "Adding…" : "Add client"}</Button>
      <Status state={state} />
    </form>
  );
}

export function TermsForm({ terms, clients }: { terms: Terms; clients: ClientOpt[] }) {
  const [state, action, pending] = useActionState(saveBillingTerms, null);
  // Controlled so a finished action doesn't reset the fields.
  const [client, setClient] = useState(terms.client_id ?? "");
  const [type, setType] = useState(terms.billing_type);
  const [bh, setBh] = useState(terms.budget_hours?.toString() ?? "");
  const [ba, setBa] = useState(terms.budget_amount?.toString() ?? "");
  const [rate, setRate] = useState(terms.rate?.toString() ?? "");
  const [from, setFrom] = useState(terms.starts_on ?? "");
  const [to, setTo] = useState(terms.ends_on ?? "");
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <input type="hidden" name="project_id" value={terms.project_id} />
      <Select name="client_id" value={client} onChange={(e) => setClient(e.target.value)} aria-label="Client">
        <option value="">No client</option>
        {clients.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
      <Select name="billing_type" value={type} onChange={(e) => setType(e.target.value)} aria-label="Billing type">
        <option value="internal">Non-billable (internal)</option>
        <option value="fixed">Fixed fee</option>
        <option value="hourly">Hourly</option>
      </Select>
      <Input name="budget_hours" type="number" min="0" step="0.5" value={bh} onChange={(e) => setBh(e.target.value)} placeholder="Hours budget" aria-label="Hours budget" />
      <Input name="budget_amount" type="number" min="0" step="1" value={ba} onChange={(e) => setBa(e.target.value)} placeholder="Budget in rupees (fixed fee)" aria-label="Budget in rupees" />
      <Input name="rate" type="number" min="0" step="1" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Rate per hour (hourly)" aria-label="Rate per hour" />
      <Input name="starts_on" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Start date" />
      <Input name="ends_on" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="End date" />
      <div className="flex items-center gap-3">
        <Button variant="secondary" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save terms"}
        </Button>
        <Status state={state} />
      </div>
    </form>
  );
}
