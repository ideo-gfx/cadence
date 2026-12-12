"use client";

import { useActionState, useState, useTransition } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { cancelProfileChange, changePassword, requestProfileChange, setNotificationPref, type ActionState } from "./actions";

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

export function NotificationToggle({ category, label, hint, enabled }: { category: string; label: string; hint: string; enabled: boolean }) {
  const [on, setOn] = useState(enabled);
  const [pending, start] = useTransition();
  return (
    <li className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-fg">{label}</p>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={pending}
        onClick={() => {
          const next = !on;
          setOn(next);
          start(async () => {
            const r = await setNotificationPref(category, next);
            if (!r?.ok) setOn(!next);
          });
        }}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? "bg-primary" : "bg-line-subtle"}`}
      >
        <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
      </button>
    </li>
  );
}
