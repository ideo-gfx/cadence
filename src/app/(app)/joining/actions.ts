"use server";

import { revalidatePath } from "next/cache";
import { hrUsers, nameOf, notify } from "@/lib/notify";
import { createClient, getProfile } from "@/lib/supabase/server";
import { vaultNotReady } from "@/lib/vault";
import type { Slot } from "@/lib/joining";

export type Result = { ok: boolean; message: string; id?: string };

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

export async function sendForms(userIds: string[]): Promise<Result> {
  const res = await call("joining_send", { p_users: userIds });
  if (!res.ok) return res;
  const sent = (res.data ?? []) as string[];
  await notify(sent, ASK);
  return { ok: true, message: sent.length ? `Form sent to ${sent.length} ${sent.length === 1 ? "person" : "people"}.` : "They already have the form." };
}

export async function remind(userId: string): Promise<Result> {
  const me = await getProfile();
  if (!me || !(me.is_admin || me.is_hr)) return { ok: false, message: "Only HR and admins can send reminders." };
  await notify([userId], { ...ASK, title: "Reminder: finish your joining form" });
  return { ok: true, message: "Reminder sent." };
}

export async function reviewItem(itemId: string, path: string, ok: boolean, note: string): Promise<Result> {
  const res = await call("joining_review", { p_item: itemId, p_path: path, p_ok: ok, p_note: note }, ok ? "Verified." : "Sent back.");
  if (res.ok && !ok) {
    await notify([res.id], { category: "documents", title: "HR sent a document back", body: note, href: "/joining" });
  }
  return res;
}
