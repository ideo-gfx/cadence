"use client";

import { useActionState, useState, useTransition } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { cancelProfileChange, changePassword, requestProfileChange, type ActionState } from "./actions";

export function PasswordForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(changePassword, null);
  return (
    <form action={action} key={state?.ok ? "done" : "form"} className="max-w-sm space-y-4">
      <Field label="Current password">
        <Input name="current" type="password" required autoComplete="current-password" />
      </Field>
      <Field label="New password" hint="At least 8 characters.">
        <Input name="password" type="password" required minLength={8} autoComplete="new-password" />
      </Field>
      <Field label="Type the new password again">
        <Input name="confirm" type="password" required minLength={8} autoComplete="new-password" />
      </Field>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Saving…" : "Change password"}</Button>
        {state && <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice>}
      </div>
    </form>
  );
}

export function ProfileForm({
  name,
  code,
  designation,
  isAdmin,
  idChangesLeft,
  blocked,
}: {
  name: string;
  code: string;
  designation: string;
  isAdmin: boolean;
  idChangesLeft: number;
  /** A request is already waiting, so no new one. */
  blocked: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(requestProfileChange, null);
  const idLocked = !isAdmin && !!code && idChangesLeft <= 0;
  return (
    <form action={action} className="max-w-sm space-y-4">
      <Field label="Full name">
        <Input name="full_name" defaultValue={name} required disabled={blocked} />
      </Field>
      <Field
        label="Employee ID"
        hint={
          isAdmin
            ? undefined
            : code
              ? `You can change this ${idChangesLeft} more time${idChangesLeft === 1 ? "" : "s"} (3 in total).`
              : "Setting it for the first time doesn't use up a change."
        }
      >
        <Input name="employee_code" defaultValue={code} disabled={blocked || idLocked} />
      </Field>
      <Field label="Designation">
        <Input name="designation" defaultValue={designation} disabled={blocked} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending || blocked}>
          {pending ? "Sending…" : isAdmin ? "Save" : "Request change"}
        </Button>
        {state && <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice>}
      </div>
    </form>
  );
}

export function CancelRequest({ id }: { id: string }) {
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        variant="ghost"
        size="sm"
        disabled={pending}
        onClick={() => start(async () => setMsg((await cancelProfileChange(id)).message))}
      >
        Cancel request
      </Button>
      {msg && <Notice tone="danger">{msg}</Notice>}
    </span>
  );
}
