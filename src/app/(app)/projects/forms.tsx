"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Badge, Button, Checkbox, Input, Notice, Select, cx } from "@/components/ui";
import { addProject, updateProject, type ActionState } from "./actions";

function Status({ state }: { state: ActionState }) {
  if (!state) return null;
  return <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice>;
}

export function AddProjectForm() {
  const [state, action, pending] = useActionState(addProject, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <Input name="name" required placeholder="Project or client name" aria-label="Project or client name" className="sm:max-w-sm" />
      <Button disabled={pending}>{pending ? "Adding…" : "Add"}</Button>
      <Status state={state} />
    </form>
  );
}

export type Lead = { id: string; name: string };

export function ProjectRow({
  project,
  leads,
  billing,
}: {
  project: { id: string; name: string; active: boolean; lead_id: string | null };
  leads: Lead[];
  /** Billing type label, or null when this viewer can't see billing terms. */
  billing?: { billable: boolean; label: string } | null;
}) {
  const [state, action, pending] = useActionState(updateProject, null);
  // Controlled on purpose: React resets uncontrolled fields to their old default
  // when a form action finishes, which wiped the lead picked just before Save.
  const [name, setName] = useState(project.name);
  const [lead, setLead] = useState(project.lead_id ?? "");
  const [active, setActive] = useState(project.active);
  return (
    <form action={action} className={cx("flex flex-wrap items-center gap-3", !project.active && "opacity-60")}>
      <input type="hidden" name="id" value={project.id} />
      <Input name="name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" className="sm:max-w-sm" />
      <Select name="lead_id" value={lead} onChange={(e) => setLead(e.target.value)} aria-label="Project lead" className="sm:max-w-56">
        <option value="">No lead</option>
        {leads.map((l) => (
          <option key={l.id} value={l.id}>
            Lead: {l.name}
          </option>
        ))}
      </Select>
      <Checkbox name="active" checked={active} onChange={(e) => setActive(e.target.checked)} label="In use" />
      <Button variant="secondary" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
      {billing && (
        <Link href="/billing" title="Change billing terms on the Billing page" prefetch={false}>
          <Badge tone={billing.billable ? "success" : "neutral"}>{billing.billable ? `Billable · ${billing.label}` : "Non-billable"}</Badge>
        </Link>
      )}
      <Status state={state} />
    </form>
  );
}
