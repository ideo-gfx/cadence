"use server";

import { revalidatePath } from "next/cache";
import { createClient, getProfile } from "@/lib/supabase/server";

export type Result = { ok: boolean; message: string };
export type ActionState = Result | null;

const MIN_PASSWORD = 8;

/** Change my own password. Asks for the current one first, so a borrowed screen can't lock me out. */
export async function changePassword(_prev: ActionState, form: FormData): Promise<ActionState> {
  const me = await getProfile();
  if (!me) return { ok: false, message: "Your session ended. Sign in again." };
  const current = String(form.get("current") ?? "");
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  if (!current) return { ok: false, message: "Enter your current password." };
  if (password.length < MIN_PASSWORD) return { ok: false, message: `Use at least ${MIN_PASSWORD} characters.` };
  if (password !== confirm) return { ok: false, message: "The two new passwords don't match." };
  if (password === current) return { ok: false, message: "Choose a password that's different from the current one." };

  const supabase = await createClient();
  const { error: checkError } = await supabase.auth.signInWithPassword({ email: me.email, password: current });
  if (checkError) return { ok: false, message: "Your current password isn't right." };
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: "Password changed." };
}

/** Ask for a change to my name, employee ID or designation. An admin approves it. */
export async function requestProfileChange(_prev: ActionState, form: FormData): Promise<ActionState> {
  const me = await getProfile();
  if (!me) return { ok: false, message: "Your session ended. Sign in again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_profile_change", {
    p_name: String(form.get("full_name") ?? ""),
    p_code: String(form.get("employee_code") ?? ""),
    p_designation: String(form.get("designation") ?? ""),
  });
  if (error) return { ok: false, message: missing(error.message) };
  revalidatePath("/settings");
  revalidatePath("/people");
  return { ok: true, message: me.is_admin ? "Saved." : "Sent to an admin for approval." };
}

export async function cancelProfileChange(id: string): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_profile_change", { p_id: id });
  if (error) return { ok: false, message: missing(error.message) };
  revalidatePath("/settings");
  revalidatePath("/people");
  return { ok: true, message: "Cancelled." };
}

export async function reviewProfileChange(id: string, approve: boolean, note: string): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_profile_change", { p_id: id, p_approve: approve, p_note: note.trim() });
  if (error) return { ok: false, message: missing(error.message) };
  revalidatePath("/people");
  revalidatePath("/settings");
  return { ok: true, message: approve ? "Approved and applied." : "Declined." };
}

const missing = (m: string) =>
  /profile_change|schema cache|does not exist/i.test(m) ? "Run supabase/migrations/0018_profile_change_requests.sql first." : m;

export async function setNotificationPref(category: string, enabled: boolean): Promise<ActionState> {
  const me = await getProfile();
  if (!me) return { ok: false, message: "Your session ended. Sign in again." };
  const supabase = await createClient();
  if (category === "chat") {
    const { error } = await supabase.from("chat_links").update({ enabled }).eq("user_id", me.id);
    return error ? { ok: false, message: error.message } : { ok: true, message: "Saved." };
  }
  const { error } = await supabase
    .from("notification_prefs")
    .upsert({ user_id: me.id, category, enabled }, { onConflict: "user_id,category" });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: "Saved." };
}
