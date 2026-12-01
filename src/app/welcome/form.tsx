"use client";

import { useActionState } from "react";
import { Button, Field, Input, Notice } from "@/components/ui";
import { setOwnPassword } from "./actions";

export function SetPasswordForm() {
  const [state, action, pending] = useActionState(setOwnPassword, null);
  return (
    <form action={action} className="space-y-4">
      <Field label="New password" hint="At least 8 characters, different from the temporary one.">
        <Input name="password" type="password" required minLength={8} autoFocus autoComplete="new-password" />
      </Field>
      <Field label="Type it again">
        <Input name="confirm" type="password" required minLength={8} autoComplete="new-password" />
      </Field>
      <Button fullWidth disabled={pending}>
        {pending ? "Saving…" : "Save and continue"}
      </Button>
      {state?.error && <Notice tone="danger">{state.error}</Notice>}
    </form>
  );
}
