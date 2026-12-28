"use server";

import { revalidatePath } from "next/cache";
import { canEditProjects, createClient, getProfile } from "@/lib/supabase/server";

export type ActionState = { ok: boolean; message: string } | null;

const numOrNull = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};

export async function saveBillingTerms(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const me = await getProfile();
    const seesMoney = !!me && (me.is_admin || me.role === "manager" || me.role === "executive");
    if (!me || !canEditProjects(me) || !seesMoney) return { ok: false, message: "You don't have permission to edit billing terms." };
    const projectId = String(form.get("project_id") ?? "");
    const type = String(form.get("billing_type") ?? "internal");
    if (!["fixed", "hourly", "internal"].includes(type)) return { ok: false, message: "Pick a billing type." };
    const budgetHours = numOrNull(form.get("budget_hours"));
    const budgetAmount = numOrNull(form.get("budget_amount"));
    const rate = numOrNull(form.get("rate"));
    if ([budgetHours, budgetAmount, rate].some((n) => Number.isNaN(n))) return { ok: false, message: "Numbers must be zero or more." };
    if (type === "hourly" && rate === null) return { ok: false, message: "Enter an hourly rate for an hourly project." };
    const clientId = String(form.get("client_id") ?? "") || null;
    const startsOn = String(form.get("starts_on") ?? "") || null;
    const endsOn = String(form.get("ends_on") ?? "") || null;
    if (startsOn && endsOn && endsOn < startsOn) return { ok: false, message: "The end date is before the start date." };
    const supabase = await createClient();
    const { error } = await supabase.from("project_billing").upsert({
      project_id: projectId,
      client_id: clientId,
      billing_type: type,
      budget_hours: budgetHours,
      budget_amount: budgetAmount,
      rate,
      starts_on: startsOn,
      ends_on: endsOn,
      updated_at: new Date().toISOString(),
    });
    if (error) return { ok: false, message: error.message };
    revalidatePath("/billing");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function addClient(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me || !canEditProjects(me)) return { ok: false, message: "You don't have permission to add clients." };
    const name = String(form.get("name") ?? "").trim();
    if (!name) return { ok: false, message: "Enter a client name." };
    const supabase = await createClient();
    const { error } = await supabase.from("clients").insert({ name });
    if (error) return { ok: false, message: error.message.includes("clients_name_key") ? "That client already exists." : error.message };
    revalidatePath("/billing");
    return { ok: true, message: `Added ${name}.` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
