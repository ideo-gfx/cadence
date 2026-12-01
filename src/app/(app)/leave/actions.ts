"use server";

import { revalidatePath } from "next/cache";
import { createClient, getProfile } from "@/lib/supabase/server";
import { LEAVE_TYPES, SETUP_MESSAGE, isMissingSetup, type LeaveType } from "@/lib/leave";
import { isIsoDate } from "@/lib/workday";

export type ActionState = { ok: boolean; message: string } | null;

function done(message: string): ActionState {
  revalidatePath("/leave");
  revalidatePath("/entry");
  revalidatePath("/team");
  return { ok: true, message };
}

const fail = (e: unknown): ActionState => ({ ok: false, message: (e as Error).message });

export async function requestLeave(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Your session ended. Sign in again." };
    const type = String(form.get("leave_type") ?? "") as LeaveType;
    const starts = String(form.get("starts_on") ?? "");
    const half = form.get("half_day") === "on";
    const ends = half ? starts : String(form.get("ends_on") ?? "") || starts;
    if (!LEAVE_TYPES.includes(type)) return { ok: false, message: "Pick a leave type." };
    if (!isIsoDate(starts) || !isIsoDate(ends)) return { ok: false, message: "Pick the dates." };
    if (ends < starts) return { ok: false, message: "The end date must be on or after the start date." };
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("request_leave", {
      p_type: type,
      p_starts: starts,
      p_ends: ends,
      p_half: half,
      p_reason: String(form.get("reason") ?? "").trim(),
    });
    if (error) return { ok: false, message: isMissingSetup(error) ? SETUP_MESSAGE : error.message };
    return done(data?.state === "approved" ? "Leave booked." : "Sent to your manager for approval.");
  } catch (e) {
    return fail(e);
  }
}

export async function reviewLeave(id: string, approve: boolean, note: string): Promise<ActionState> {
  try {
    if (!approve && !note.trim()) return { ok: false, message: "Say why you're declining it." };
    const supabase = await createClient();
    const { error } = await supabase.rpc("review_leave", { p_id: id, p_approve: approve, p_note: note.trim() });
    if (error) return { ok: false, message: isMissingSetup(error) ? SETUP_MESSAGE : error.message };
    return done(approve ? "Approved." : "Declined.");
  } catch (e) {
    return fail(e);
  }
}

export async function cancelLeave(id: string): Promise<ActionState> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc("cancel_leave", { p_id: id });
    if (error) return { ok: false, message: isMissingSetup(error) ? SETUP_MESSAGE : error.message };
    return done("Cancelled.");
  } catch (e) {
    return fail(e);
  }
}

// Admin: company holidays and yearly allowances. Row-level security checks admin rights.

export async function addHoliday(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const date = String(form.get("holiday_date") ?? "");
    const name = String(form.get("name") ?? "").trim();
    if (!isIsoDate(date) || !name) return { ok: false, message: "Enter a date and a name." };
    const supabase = await createClient();
    const { error } = await supabase.from("holidays").upsert({ holiday_date: date, name });
    if (error) return { ok: false, message: isMissingSetup(error) ? SETUP_MESSAGE : error.message };
    return done(`Added ${name}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function removeHoliday(date: string): Promise<ActionState> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.from("holidays").delete().eq("holiday_date", date);
    if (error) return { ok: false, message: isMissingSetup(error) ? SETUP_MESSAGE : error.message };
    return done("Removed.");
  } catch (e) {
    return fail(e);
  }
}

export async function updatePolicy(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const supabase = await createClient();
    for (const type of LEAVE_TYPES) {
      const raw = String(form.get(type) ?? "").trim();
      const days = raw === "" ? null : Number(raw);
      if (days !== null && (!Number.isFinite(days) || days < 0 || days > 365)) {
        return { ok: false, message: "Use a number of days between 0 and 365, or leave it empty for no limit." };
      }
      const { error } = await supabase
        .from("leave_policy")
        .update({ days_per_year: days, updated_at: new Date().toISOString() })
        .eq("leave_type", type);
      if (error) return { ok: false, message: isMissingSetup(error) ? SETUP_MESSAGE : error.message };
    }
    return done("Allowances saved.");
  } catch (e) {
    return fail(e);
  }
}
