"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MIN_DATE } from "@/lib/workday";
import { Field, Input } from "./ui";

/**
 * Jump to any past day, beyond the quick strip of recent days.
 * Future dates can't be picked, and an empty or invalid box is ignored.
 */
export function DatePicker({ current, max }: { current: string; max: string }) {
  const router = useRouter();
  const [value, setValue] = useState(current);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  // While someone types a year, the box passes through dates like 0002 and 0020.
  // Wait a moment after the last change, and ignore anything before MIN_DATE.
  const go = (date: string) => {
    setValue(date);
    clearTimeout(timer.current);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < MIN_DATE || date > max) return;
    timer.current = setTimeout(() => router.push(date === max ? "/entry" : `/entry?date=${date}`), 500);
  };

  return (
    <div className="-mt-3 mb-6 flex flex-wrap items-end gap-3">
      <Field label="Pick another date" className="w-44">
        <Input type="date" min={MIN_DATE} max={max} value={value} onChange={(e) => go(e.target.value)} />
      </Field>
      <p className="pb-2 text-xs text-muted">Fill in or fix any past day.</p>
    </div>
  );
}
