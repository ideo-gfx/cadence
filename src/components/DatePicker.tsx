"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field, Input } from "./ui";

/**
 * Jump to any past day, beyond the quick strip of recent days.
 * Future dates can't be picked, and an empty or invalid box is ignored.
 */
export function DatePicker({ current, max }: { current: string; max: string }) {
  const router = useRouter();
  const [value, setValue] = useState(current);

  const go = (date: string) => {
    setValue(date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > max) return;
    router.push(date === max ? "/entry" : `/entry?date=${date}`);
  };

  return (
    <div className="-mt-3 mb-6 flex flex-wrap items-end gap-3">
      <Field label="Pick another date" className="w-44">
        <Input type="date" max={max} value={value} onChange={(e) => go(e.target.value)} />
      </Field>
      <p className="pb-2 text-xs text-muted">Fill in or fix any past day.</p>
    </div>
  );
}
