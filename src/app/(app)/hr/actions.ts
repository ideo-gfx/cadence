"use server";

import { revalidatePath } from "next/cache";
import { createClient, getProfile } from "@/lib/supabase/server";

export type HrDayResult = { ok: boolean; message: string };

/** Final approval of days the manager has already approved. HR or an admin only (checked in the database). */
export async function hrApproveDays(ids: string[]): Promise<HrDayResult> {
  if (ids.length === 0) return { ok: false, message: "Nothing to approve." };
  if (!(await getProfile())) return { ok: false, message: "Your session ended. Sign in again." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_approve_days", { p_ids: ids });
  if (error) return { ok: false, message: error.message };
  revalidatePath("/hr");
  const n = Number(data ?? 0);
  return { ok: true, message: n === 1 ? "Approved." : `Approved ${n} days.` };
}

export async function hrReturnDay(id: string, reason: string): Promise<HrDayResult> {
  if (!reason.trim()) return { ok: false, message: "Say why you're sending it back." };
  if (!(await getProfile())) return { ok: false, message: "Your session ended. Sign in again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("hr_return_day", { p_id: id, p_reason: reason.trim() });
  if (error) return { ok: false, message: error.message };
  revalidatePath("/hr");
  return { ok: true, message: "Sent back." };
}
