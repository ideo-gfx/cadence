"use server";

import { revalidatePath } from "next/cache";
import { loadAttendance } from "@/lib/attendance";
import { BANKS } from "@/lib/banks";
import { buildPayslip, firstOf, payrollNotReady, unpaidDays, type PayItem, type PayKind } from "@/lib/payroll";
import { createClient, getProfile, type Profile } from "@/lib/supabase/server";
import { addDays, isWorkingDay, teamToday } from "@/lib/workday";

export type ActionState = { ok: boolean; message: string } | null;
const SETUP = "Payroll isn't switched on yet. Run supabase/migrations/0019_payroll.sql in the Supabase SQL Editor.";
const canEdit = (p: Profile | null) => !!p && (p.is_admin || p.is_hr);

async function guard() {
  const me = await getProfile();
  if (!canEdit(me)) throw new Error("Only HR and admins can change payroll.");
  return me!;
}
const fail = (e: unknown, ready = true): ActionState => ({
  ok: false,
  message: ready ? (e as Error).message : SETUP,
});
const done = (message: string, id?: string): ActionState => {
  revalidatePath("/payroll");
  if (id) revalidatePath(`/payroll/${id}`);
  return { ok: true, message };
};

export async function saveBank(userId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    await guard();
    const bank_name = String(form.get("bank_name") ?? "").trim();
    const ifsc = String(form.get("ifsc") ?? "").trim().toUpperCase();
    const account_number = String(form.get("account_number") ?? "").replace(/\s+/g, "");
    if (!bank_name) return { ok: false, message: "Pick the bank." };
    if (!BANKS.some((b) => b.name === bank_name) && !bank_name) return { ok: false, message: "Pick the bank." };
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return { ok: false, message: "That IFSC code doesn't look right (like HDFC0001234)." };
    if (!/^\d{6,18}$/.test(account_number)) return { ok: false, message: "The account number should be 6 to 18 digits." };
    const supabase = await createClient();
    const { error } = await supabase.from("bank_details").upsert({
      user_id: userId,
      account_holder: String(form.get("account_holder") ?? "").trim(),
      account_number,
      bank_name,
      ifsc,
      branch: String(form.get("branch") ?? "").trim(),
      account_type: String(form.get("account_type") ?? "Savings"),
      updated_at: new Date().toISOString(),
    });
    if (error) return fail(error, !payrollNotReady(error));
    return done("Bank details saved.", userId);
  } catch (e) {
    return fail(e);
  }
}

export async function addPayItem(userId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    await guard();
    const kind = String(form.get("kind") ?? "") as PayKind;
    const name = String(form.get("name") ?? "").trim();
    const amount = Number(String(form.get("annual_amount") ?? "").replace(/,/g, ""));
    if (!["earning", "variable", "deduction"].includes(kind)) return { ok: false, message: "Pick a type." };
    if (!name) return { ok: false, message: "Give the line a name." };
    if (!Number.isFinite(amount) || amount < 0) return { ok: false, message: "Enter the yearly amount." };
    const supabase = await createClient();
    const { error } = await supabase.from("pay_items").insert({ user_id: userId, kind, name, annual_amount: amount });
    if (error) return fail(error, !payrollNotReady(error));
    return done("Added.", userId);
  } catch (e) {
    return fail(e);
  }
}

export async function removePayItem(id: string, userId: string): Promise<ActionState> {
  try {
    await guard();
    const supabase = await createClient();
    const { error } = await supabase.from("pay_items").delete().eq("id", id);
    if (error) return fail(error);
    return done("Removed.", userId);
  } catch (e) {
    return fail(e);
  }
}

/** Drafts a payslip for everyone with a pay structure. Disbursed payslips are left alone. */
export async function generateMonth(month: string): Promise<ActionState> {
  try {
    const me = await guard();
    if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, message: "Pick a month." };
    const supabase = await createClient();
    const attendance = await loadAttendance(supabase, me, month, teamToday());
    const { data: itemData, error } = await supabase.from("pay_items").select("*");
    if (error) return fail(error, !payrollNotReady(error));
    const items = (itemData ?? []) as PayItem[];
    const { data: existing } = await supabase.from("payslips").select("user_id, disbursed_at").eq("month", firstOf(month));
    const locked = new Set((existing ?? []).filter((s) => s.disbursed_at).map((s) => s.user_id as string));
    // Pay is a share of the whole month's working days, so joiners and leavers are pro-rated.
    const working: string[] = [];
    for (let d = attendance.from; d <= attendance.to; d = addDays(d, 1)) if (isWorkingDay(d) && !attendance.holidays.has(d)) working.push(d);
    const { data: people, error: peopleError } = await supabase.from("profiles").select("id, joined_on, last_working_day, active");
    if (peopleError) return fail(peopleError);
    const personById = new Map((people ?? []).map((p) => [p.id as string, p as { joined_on: string | null; last_working_day: string | null; active: boolean }]));
    const byPerson = new Map<string, PayItem[]>();
    for (const i of items) byPerson.set(i.user_id, [...(byPerson.get(i.user_id) ?? []), i]);
    const skipped: string[] = [];
    const rows = [...byPerson.entries()]
      .filter(([id]) => !locked.has(id))
      .flatMap(([id, mine]) => {
        const att = attendance.rows.find((r) => r.person.id === id);
        const person = personById.get(id);
        // A deactivated person with no last working day can't be pro-rated, so no draft.
        const gone = person && person.active === false && !person.last_working_day;
        const lop = gone ? null : unpaidDays(working, person ?? {}, att?.leave.unpaid ?? 0);
        if (lop === null) { skipped.push(id); return []; } // not employed this month
        return [{ user_id: id, month: firstOf(month), working_days: working.length, lop_days: lop, ...buildPayslip(mine, working.length, lop) }];
      });
    // An earlier draft for someone now outside the month must not be disbursed with the rest.
    if (skipped.length) {
      const { error: e3 } = await supabase.from("payslips").delete().eq("month", firstOf(month)).is("disbursed_at", null).in("user_id", skipped);
      if (e3) return fail(e3);
    }
    if (rows.length === 0) return { ok: false, message: "Nobody with a pay structure was employed that month." };
    const { error: e2 } = await supabase.from("payslips").upsert(rows, { onConflict: "user_id,month" });
    if (e2) return fail(e2);
    return done(`Drafted ${rows.length} payslip${rows.length === 1 ? "" : "s"}. Check them, then mark them disbursed.`);
  } catch (e) {
    return fail(e);
  }
}

export async function setLopDays(slipId: string, userId: string, lop: number): Promise<ActionState> {
  try {
    await guard();
    if (!Number.isFinite(lop) || lop < 0) return { ok: false, message: "Enter the loss-of-pay days." };
    const supabase = await createClient();
    const { data: slip } = await supabase.from("payslips").select("*").eq("id", slipId).maybeSingle();
    if (!slip) return { ok: false, message: "Payslip not found." };
    if (slip.disbursed_at) return { ok: false, message: "That payslip is already disbursed." };
    const { data: items } = await supabase.from("pay_items").select("*").eq("user_id", userId);
    const built = buildPayslip((items ?? []) as PayItem[], Number(slip.working_days), lop);
    const { error } = await supabase.from("payslips").update({ lop_days: lop, ...built }).eq("id", slipId);
    if (error) return fail(error);
    return done("Updated.", userId);
  } catch (e) {
    return fail(e);
  }
}

/** Marks payslips disbursed: one person, or everyone still in draft for the month. */
export async function markDisbursed(month: string, userId?: string): Promise<ActionState> {
  try {
    const me = await guard();
    const supabase = await createClient();
    let q = supabase
      .from("payslips")
      .update({ disbursed_at: new Date().toISOString(), disbursed_by: me.id })
      .eq("month", firstOf(month))
      .is("disbursed_at", null);
    if (userId) q = q.eq("user_id", userId);
    const { data, error } = await q.select("id");
    if (error) return fail(error);
    const n = data?.length ?? 0;
    if (n === 0) return { ok: false, message: "Nothing to disburse. Generate the payslips first." };
    return done(`${n} payslip${n === 1 ? "" : "s"} marked disbursed. They're now available to download.`, userId);
  } catch (e) {
    return fail(e);
  }
}
