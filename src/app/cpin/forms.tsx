"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { PinInput } from "./PinInput";
import { confirmReset, createCpin, requestReset, unlockCpin } from "./actions";

export function CreateForm() {
  const [state, action, pending] = useActionState(createCpin, null);
  return (
    <form action={action} className="space-y-4">
      <Field label="Choose a CPIN" hint="4 digits you'll remember. Don't use your birth year.">
        <PinInput name="pin" label="New CPIN" autoFocus />
      </Field>
      <Field label="Type it again">
        <PinInput name="confirm" label="Confirm CPIN" />
      </Field>
      <Button fullWidth disabled={pending}>
        {pending ? "Saving…" : "Create CPIN"}
      </Button>
      {state?.error && <Notice tone="danger">{state.error}</Notice>}
    </form>
  );
}

export function UnlockForm() {
  const [state, action, pending] = useActionState(unlockCpin, null);
  return (
    <form action={action} className="space-y-4">
      <PinInput name="pin" label="CPIN" autoFocus autoSubmit />
      <Button fullWidth disabled={pending}>
        {pending ? "Checking…" : "Unlock"}
      </Button>
      {state?.error && <Notice tone="danger">{state.error}</Notice>}
      <p className="text-center text-sm">
        <Link href="/cpin/forgot" className="text-brand-fg hover:underline">
          Forgot CPIN?
        </Link>
      </p>
    </form>
  );
}

export function ForgotForm() {
  const [asked, ask, asking] = useActionState(requestReset, null);
  const [done, confirm, confirming] = useActionState(confirmReset, null);
  const sent = asked?.sent || done?.sent;
  if (!sent) {
    return (
      <form action={ask} className="space-y-4">
        <Field label="Sign-in password" hint="We'll then email you a 6-digit code.">
          <Input name="password" type="password" required autoFocus autoComplete="current-password" />
        </Field>
        <Button fullWidth disabled={asking}>
          {asking ? "Sending…" : "Email me a code"}
        </Button>
        {(asked?.error || done?.error) && <Notice tone="danger">{asked?.error ?? done?.error}</Notice>}
      </form>
    );
  }
  return (
    <form action={confirm} className="space-y-4">
      <Notice tone="info">Code sent to your work email. It works for 10 minutes.</Notice>
      <Field label="6-digit code">
        <Input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoFocus autoComplete="one-time-code" />
      </Field>
      <Field label="New CPIN">
        <PinInput name="pin" label="New CPIN" />
      </Field>
      <Field label="Type it again">
        <PinInput name="confirm" label="Confirm CPIN" />
      </Field>
      <Button fullWidth disabled={confirming}>
        {confirming ? "Saving…" : "Reset CPIN"}
      </Button>
      {done?.error && <Notice tone="danger">{done.error}</Notice>}
    </form>
  );
}
