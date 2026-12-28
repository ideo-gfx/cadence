"use server";

import { approversOf, fmtDate, hrUsers, leaveOf, nameOf, notify } from "@/lib/notify";
import { revalidatePath } from "next/cache";
import { canManageLeave, createClient, getProfile } from "@/lib/supabase/server";
import { emailConfigured, isTestAccount, sendEach } from "@/lib/email";
import { policyEmail } from "@/lib/policy-email";
import { createAdminClient } from "@/lib/supabase/admin";
import { LEAVE_TYPES, SETUP_MESSAGE, isMissingSetup, type LeaveType } from "@/lib/leave";
import { isIsoDate, teamToday } from "@/lib/workday";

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
    if (starts < `${teamToday().slice(0, 7)}-01`) return { ok: false, message: "Leave can't be requested for a previous month. Ask HR to record it for you." };
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("request_leave", {
      p_type: type,
      p_starts: starts,
      p_ends: ends,
      p_half: half,
      p_reason: String(form.get("reason") ?? "").trim(),
    });
    if (error) return { ok: false, message: isMissingSetup(error) ? SETUP_MESSAGE : error.message };
    {
      const who = me.full_name || me.email;
      const range = starts === ends ? fmtDate(starts) : `${fmtDate(starts)} to ${fmtDate(ends)}`;
      if (data?.state !== "approved") {
        const toHr = !!data?.manager_approved_at;
        await notify(toHr ? await hrUsers() : await approversOf(me.id), { category: "leave", title: `${who} applied for leave`, body: range, href: toHr ? "/hr" : "/leave" }, me.id);
      }
    }
    return done(data?.state === "approved" ? "Leave booked." : data?.manager_approved_at ? "Sent to HR for approval." : "Sent to your manager for approval.");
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
    const l = await leaveOf(id);
    if (l) {
      const range = l.starts_on === l.ends_on ? fmtDate(l.starts_on) : `${fmtDate(l.starts_on)} to ${fmtDate(l.ends_on)}`;
      if (approve) {
        await notify([l.user_id], { category: "leave", title: "Your manager approved your leave", body: `${range}. Waiting for HR.`, href: "/leave" });
        await notify(await hrUsers(), { category: "leave", title: `${await nameOf(l.user_id)}'s leave needs HR approval`, body: range, href: "/hr" });
      } else {
        await notify([l.user_id], { category: "leave", title: "Your leave was declined", body: `${range}. ${note.trim()}`, href: "/leave" });
      }
    }
    return done(approve ? "Approved. HR gives the final approval." : "Declined.");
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
      // Carry-forward caps come from migration 0011; only sent once the form shows them.
      const capRaw = form.has(`${type}_carry`) ? String(form.get(`${type}_carry`) ?? "").trim() : undefined;
      const cap = capRaw === undefined || capRaw === "" ? null : Number(capRaw);
      if (cap !== null && (!Number.isFinite(cap) || cap < 0 || cap > 365)) {
        return { ok: false, message: "Use a carry-forward cap between 0 and 365, or leave it empty for none." };
      }
      const { error } = await supabase
        .from("leave_policy")
        .update({
          days_per_year: days,
          ...(capRaw === undefined ? {} : { carry_forward_max: cap }),
          updated_at: new Date().toISOString(),
        })
        .eq("leave_type", type);
      if (error) return { ok: false, message: isMissingSetup(error) ? SETUP_MESSAGE : error.message };
    }
    return done("Allowances saved.");
  } catch (e) {
    return fail(e);
  }
}

// HR: leave on someone's behalf, decisions, cancellations, adjustments, carry-forward.
// The database functions check HR or admin rights and log every change.

const HR_SETUP = "Run supabase/migrations/0011_hr_lifecycle.sql once in the Supabase SQL Editor first.";
const hrFail = (error: { code?: string; message?: string }): ActionState => ({
  ok: false,
  message: isMissingSetup(error) ? HR_SETUP : (error.message ?? "Something went wrong."),
});

export async function hrRecordLeave(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const person = String(form.get("user_id") ?? "");
    const type = String(form.get("leave_type") ?? "") as LeaveType;
    const starts = String(form.get("starts_on") ?? "");
    const half = form.get("half_day") === "on";
    const ends = half ? starts : String(form.get("ends_on") ?? "") || starts;
    const note = String(form.get("reason") ?? "").trim();
    if (!person) return { ok: false, message: "Pick a person." };
    if (!LEAVE_TYPES.includes(type)) return { ok: false, message: "Pick a leave type." };
    if (!isIsoDate(starts) || !isIsoDate(ends)) return { ok: false, message: "Pick the dates." };
    if (!note) return { ok: false, message: "Add a note saying why HR is recording it." };
    const supabase = await createClient();
    const { error } = await supabase.rpc("hr_record_leave", {
      p_user: person,
      p_type: type,
      p_starts: starts,
      p_ends: ends,
      p_half: half,
      p_reason: note,
    });
    if (error) return hrFail(error);
    revalidatePath("/attendance");
    return done("Leave recorded and approved.");
  } catch (e) {
    return fail(e);
  }
}

export async function hrDecideLeave(id: string, approve: boolean, note: string): Promise<ActionState> {
  try {
    if (!note.trim()) return { ok: false, message: "Add a note for the record." };
    const supabase = await createClient();
    const { error } = await supabase.rpc("hr_decide_leave", { p_id: id, p_approve: approve, p_note: note.trim() });
    if (error) return hrFail(error);
    const l = await leaveOf(id);
    if (l) {
      const range = l.starts_on === l.ends_on ? fmtDate(l.starts_on) : `${fmtDate(l.starts_on)} to ${fmtDate(l.ends_on)}`;
      await notify([l.user_id], { category: "leave", title: approve ? "Your leave is approved" : "Your leave was declined", body: `${range}. ${note.trim()}`, href: "/leave" });
    }
    return done(approve ? "Approved." : "Declined.");
  } catch (e) {
    return fail(e);
  }
}

export async function hrCancelLeave(id: string, note: string): Promise<ActionState> {
  try {
    if (!note.trim()) return { ok: false, message: "Say why it's being cancelled." };
    const supabase = await createClient();
    const { error } = await supabase.rpc("hr_cancel_leave", { p_id: id, p_note: note.trim() });
    if (error) return hrFail(error);
    revalidatePath("/attendance");
    return done("Cancelled.");
  } catch (e) {
    return fail(e);
  }
}

export async function hrAdjustLeave(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const person = String(form.get("user_id") ?? "");
    const type = String(form.get("leave_type") ?? "") as LeaveType;
    const year = Number(form.get("leave_year"));
    const days = Number(String(form.get("days") ?? "").trim());
    const kind = String(form.get("kind") ?? "");
    const reason = String(form.get("reason") ?? "").trim();
    if (!person) return { ok: false, message: "Pick a person." };
    if (!LEAVE_TYPES.includes(type)) return { ok: false, message: "Pick a leave type." };
    if (!Number.isFinite(days) || days === 0) return { ok: false, message: "Enter the days to add, or a minus number to take away." };
    if (!reason) return { ok: false, message: "Add a reason." };
    const supabase = await createClient();
    const { error } = await supabase.rpc("hr_adjust_leave", {
      p_user: person,
      p_type: type,
      p_year: year,
      p_days: days,
      p_kind: kind,
      p_reason: reason,
    });
    if (error) return hrFail(error);
    return done("Balance updated.");
  } catch (e) {
    return fail(e);
  }
}

export async function hrCarryForward(toYear: number): Promise<ActionState> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("hr_carry_forward", { p_to_year: toYear });
    if (error) return hrFail(error);
    return done(`Carried forward for ${Number(data ?? 0)} balance(s). Running it again updates the amounts.`);
  } catch (e) {
    return fail(e);
  }
}

/** HR or admin: the leave policy mail to every active person. Goes out once, from the live app only. */
export async function sendPolicyMail(): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me || !canManageLeave(me)) return { ok: false, message: "Only HR or an admin can send this." };
    if (!emailConfigured()) return { ok: false, message: "Mail only goes out from the live app." };
    const db = createAdminClient();
    const kind = "leave_policy_2027";
    const { data: before } = await db.from("report_runs").select("run_date").eq("kind", kind).limit(1);
    if (before?.length) return { ok: false, message: "This mail has already been sent." };
    // The insert claims the send, so a second click on the same day can't send it twice.
    const { error: claimed } = await db.from("report_runs").insert({ run_date: teamToday(), kind });
    if (claimed) return { ok: false, message: claimed.code === "23505" ? "This mail has already been sent." : claimed.message };
    const { data: people } = await db.from("profiles").select("email, full_name").eq("active", true);
    const to = (people ?? []).filter((p) => p.email && !isTestAccount(p.email as string));
    const res = await sendEach(to.map((p) => ({ to: p.email as string, ...policyEmail(p.full_name as string | null) })));
    // Nothing went out: release the claim so it can be tried again.
    if (!res.sent.length) await db.from("report_runs").delete().eq("kind", kind);
    else await db.from("report_runs").update({ emailed: true, recipients: res.sent.length }).eq("kind", kind);
    if (res.error) return { ok: false, message: `Sent to ${res.sent.length} of ${to.length}: ${res.error}` };
    return done(`Sent to ${res.sent.length} people.`);
  } catch (e) {
    return fail(e);
  }
}
