"use client";

import { Input } from "@/components/ui";

/** A 4-digit CPIN box: digits only, masked, number keypad on phones. */
export function PinInput({
  name,
  autoFocus,
  label,
  autoSubmit,
}: {
  name: string;
  autoFocus?: boolean;
  label: string;
  /** Submit the form as soon as the 4th digit is typed. */
  autoSubmit?: boolean;
}) {
  return (
    <Input
      name={name}
      type="password"
      inputMode="numeric"
      pattern="[0-9]{4}"
      maxLength={4}
      required
      autoFocus={autoFocus}
      autoComplete="off"
      aria-label={label}
      placeholder="• • • •"
      className="text-center text-xl tracking-[0.6em]"
      onInput={(e) => {
        const input = e.currentTarget;
        input.value = input.value.replace(/\D/g, "");
        if (autoSubmit && input.value.length === 4) input.form?.requestSubmit();
      }}
    />
  );
}
