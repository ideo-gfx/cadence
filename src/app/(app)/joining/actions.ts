"use server";

import { revalidatePath } from "next/cache";
import { emailConfigured, isTestAccount, sendEach } from "@/lib/email";
import { joiningInviteEmail, joiningReminderEmail } from "@/lib/joining-email";
import { hrUsers, nameOf, notify } from "@/lib/notify";
import { createClient, getProfile } from "@/lib/supabase/server";
import { vaultNotReady } from "@/lib/vault";
import { loadJoining, type Slot } from "@/lib/joining";

export type Result = { ok: boolean; message: string; id?: string; warn?: boolean };

const SETUP = "The joining form isn't switched on yet. Run supabase/migrations/0046_joining_form.sql in the Supabase SQL Editor.";

function refresh() {
  for (const p of ["/joining", "/documents", "/documents/me", "/home"]) revalidatePath(p);
  revalidatePath("/documents/[id]", "page");
  revalidatePath("/documents/[id]/joining", "page");
}

/** The database functions check who is asking and what is still editable. */
async function call(fn: string, args: Record<string, unknown>, message = "Saved."): Promise<Result & { data?: unknown }> {
  const me = await getProfile();
  if (!me) return { ok: false, message: "Sign in again." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, message: vaultNotReady(error) || /could not find the function/i.test(error.message) ? SETUP : error.message };
  refresh();
  return { ok: true, message, data, id: typeof data === "string" ? data : undefined };
}

export async function saveDetails(firstCompany: boolean, joinedOn: string, ctc: number | null) {
  return call("joining_save_details", { p_first_company: firstCompany, p_joined_on: joinedOn || null, p_ctc: ctc });
}

/**
 * Uses the same rule as Settings: an admin approves an employee ID before it goes on the profile.
 * Name and designation are passed unchanged; the database reads an empty one as "clear it".
 */
export async function saveEmployeeId(code: string): Promise<Result> {
  const me = await getProfile();
  if (!me) return { ok: false, message: "Sign in first." };
  const value = code.trim();
  if (!value || value === (me.employee_code ?? "")) return { ok: true, message: "" };
  const supabase = await createClient();
  const { data: pending } = await supabase.from("profile_change_requests").select("employee_code").eq("user_id", me.id).eq("state", "pending").maybeSingle();
  if (pending?.employee_code === value) return { ok: true, message: "" };
  const { error } = await supabase.rpc("request_profile_change", { p_name: me.full_name ?? "", p_code: value, p_designation: me.designation ?? "" });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: me.is_admin ? "saved" : "waiting" };
}

export async function saveCompany(id: string | null, c: { company: string; role: string; started_on: string; ended_on: string; ctc: number | null }) {
  return call("joining_save_company", {
    p_id: id, p_company: c.company, p_role: c.role, p_started_on: c.started_on || null, p_ended_on: c.ended_on || null, p_ctc: c.ctc,
  });
}

export async function removeCompany(id: string, paths: string[]) {
  const res = await call("joining_remove_company", { p_id: id }, "Removed.");
  if (res.ok && paths.length) await (await createClient()).storage.from("vault").remove(paths);
  return res;
}

export async function saveItem(input: {
  slot: Slot; id: string | null; companyId: string | null; title: string; org: string; year: number | null; path: string | null; fileName: string | null;
}) {
  return call("joining_save_item", {
    p_slot: input.slot, p_id: input.id, p_company: input.companyId, p_title: input.title, p_org: input.org,
    p_year: input.year, p_path: input.path, p_file_name: input.fileName,
  });
}

export async function removeItem(id: string, path: string | null) {
  const res = await call("joining_remove_item", { p_id: id }, "Removed.");
  if (res.ok && path) await (await createClient()).storage.from("vault").remove([path]);
  return res;
}

export async function submitForm(consent: boolean) {
  // Letters from companies that submit drops ("first company") would otherwise stay in storage.
  const me0 = await getProfile();
  const supabase = await createClient();
  // Any waiting profile change is enough: only one can be open at a time, so it may be blocking the ID.
  if (me0 && !me0.employee_code) {
    const { data: pending } = await supabase.from("profile_change_requests").select("id").eq("user_id", me0.id).eq("state", "pending").limit(1);
    if (!pending?.length) return { ok: false, message: "Add your Employee ID on the IDEO letter step, then submit." };
  }
  const uploaded = async () => {
    const { data } = await supabase.from("joining_items").select("storage_path").eq("user_id", me0?.id ?? "").not("storage_path", "is", null);
    return (data ?? []).map((r) => r.storage_path as string);
  };
  const before = me0 ? await uploaded() : [];
  const res = await call("joining_submit", { p_consent: consent }, "Submitted. HR will check your documents.");
  if (res.ok) {
    const kept = new Set(await uploaded());
    const dropped = before.filter((p) => !kept.has(p));
    if (dropped.length) await supabase.storage.from("vault").remove(dropped);
    const me = me0!;
    await notify(await hrUsers(), {
      category: "documents",
      title: `${await nameOf(me.id)} submitted their joining form`,
      body: "Documents are waiting to be verified.",
      href: `/documents/${me.id}/joining`,
    }, me.id);
  }
  return res;
}

const ASK = { category: "documents" as const, title: "Fill in your joining form", body: "Upload your documents for background verification.", href: "/joining" };

type Mail = { to: string; subject: string; html: string; text: string };

/** Emails on GA only. Says what happened, so HR knows whether to share the link by hand. */
async function mail(items: Mail[]): Promise<{ text: string; warn?: boolean }> {
  const real = items.filter((i) => !isTestAccount(i.to));
  if (real.length === 0) return { text: "No email for test accounts." };
  if (!emailConfigured()) return { text: "Email goes out on GA only." };
  try {
    const { sent, error } = await sendEach(real);
    if (error) {
      console.error("[joining] email failed:", error);
      return { text: `Emailed ${sent.length} of ${real.length}; the rest failed. Share the form link with them.`, warn: true };
    }
    return { text: "Email sent." };
  } catch (e) {
    console.error("[joining] email failed:", e);
    return { text: "The email didn't go out. Share the form link instead.", warn: true };
  }
}

export async function sendForms(userIds: string[]): Promise<Result> {
  const res = await call("joining_send", { p_users: userIds });
  if (!res.ok) return res;
  const sent = (res.data ?? []) as string[];
  if (!sent.length) return { ok: true, message: "They already have the form." };
  await notify(sent, ASK);
  const supabase = await createClient();
  const { data: people } = await supabase.from("profiles").select("email, full_name").in("id", sent);
  const note = await mail((people ?? []).map((p) => ({ to: p.email as string, ...joiningInviteEmail(p.full_name as string | null) })));
  return { ok: true, message: `Form sent to ${sent.length} ${sent.length === 1 ? "person" : "people"}. ${note.text}`, warn: note.warn };
}

export async function remind(userId: string): Promise<Result> {
  const me = await getProfile();
  if (!me || !(me.is_admin || me.is_hr)) return { ok: false, message: "Only HR and admins can send reminders." };
  const supabase = await createClient();
  const [{ data }, { data: person }] = await Promise.all([
    loadJoining(supabase, userId),
    supabase.from("profiles").select("email, full_name, active").eq("id", userId).maybeSingle(),
  ]);
  if (!data || data.form.status === "submitted" || !person?.active) return { ok: false, message: "There is nothing to remind them about." };
  await notify([userId], { ...ASK, title: "Reminder: finish your joining form" });
  const note = await mail([{ to: person.email as string, ...joiningReminderEmail(person.full_name as string | null, data) }]);
  return { ok: true, message: `Reminder sent. ${note.text}`, warn: note.warn };
}

export async function reviewItem(itemId: string, path: string, ok: boolean, note: string): Promise<Result> {
  const res = await call("joining_review", { p_item: itemId, p_path: path, p_ok: ok, p_note: note }, ok ? "Verified." : "Sent back.");
  if (res.ok && !ok) {
    await notify([res.id], { category: "documents", title: "HR sent a document back", body: note, href: "/joining" });
  }
  return res;
}
