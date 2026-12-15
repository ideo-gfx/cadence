"use client";

import { useRouter } from "next/navigation";
import { MIN_DATE } from "@/lib/workday";
import { DateField } from "./ui";

/** A custom date for the day picker: jump to any past day. Future days can't be picked. */
export function DatePicker({ current, max }: { current: string; max: string }) {
  const router = useRouter();
  return (
    <div className="w-44">
      <DateField
        aria-label="Pick a custom date"
        placeholder="Custom date"
        min={MIN_DATE}
        max={max}
        value={current}
        onChange={(e) => {
          const date = e.target.value;
          if (/^\d{4}-\d{2}-\d{2}$/.test(date) && date >= MIN_DATE && date <= max) {
            router.push(date === max ? "/entry" : `/entry?date=${date}`);
          }
        }}
      />
    </div>
  );
}
