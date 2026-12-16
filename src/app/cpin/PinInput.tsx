"use client";

import { Input } from "@/components/ui";

/** A 4-digit CPIN box: digits only, masked, number keypad on phones. */
export function PinInput({ name, autoFocus, label }: { name: string; autoFocus?: boolean; label: string }) {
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
        e.currentTarget.value = e.currentTarget.value.replace(/\D/g, "");
      }}
    />
  );
}
