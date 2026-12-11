"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field, Input } from "./ui";

/**
 * Jump to any day in the entry window, past the quick strip of recent days.
 * Dates outside min/max can't be picked, and an empty or invalid box is ignored.
 */
export function DatePicker({ current, min, max }: { current: string; min: string; max: string }) {
  const router = useRouter();
  const [value, setValue] = useState(current);

  const go = (date: string) => {
    setValue(date);
    if (!date || date < min || date > max) return;
    router.push(date === max ? "/entry" : `/entry?date=${date}`);
  };

  return (
    <div className="-mt-3 mb-6 flex flex-wrap items-end gap-3">
      <Field label="Pick another date" className="w-44">
        <Input type="date" min={min} max={max} value={value} onChange={(e) => go(e.target.value)} />
      </Field>
      <p className="pb-2 text-xs text-muted">Fill in or fix any day in the last 30 days.</p>
    </div>
  );
}
