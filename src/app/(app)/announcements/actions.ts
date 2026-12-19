"use server";

import { revalidatePath } from "next/cache";
import { getProfile } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { notify } from "@/lib/notify";
import { REACTIONS, SETUP, canPost, companyNotReady, type AnnouncementCategory } from "@/lib/company";

export type ActionState = { ok: boolean; message: string } | null;

const fail = (e: { message?: string } | null | undefined): ActionState => ({
  ok: false,
  message: companyNotReady(e) ? SETUP : (e?.message ?? "Something went wrong."),
});

export async function postAnnouncement(_prev: ActionState, form: FormData): Promise<ActionState> {
  const me = await getProfile();
  if (!me) return { ok: false, message: "Sign in again." };
  if (!canPost(me)) return { ok: false, message: "Only HR, Leadership and admin can post." };
  const title = String(form.get("title") ?? "").trim();
  const body = String(form.get("body") ?? "").trim();
  const category = String(form.get("category") ?? "company") as AnnouncementCategory;
  const expires = String(form.get("expires_on") ?? "").trim();
  if (!title) return { ok: false, message: "Add a title." };
  if (!["company", "policy", "event"].includes(category)) return { ok: false, message: "Pick a category." };
  const db = createAdminClient();
  const { data, error } = await db
    .from("announcements")
    .insert({ title, body, category, pinned: form.get("pinned") === "on", expires_on: /^\d{4}-\d{2}-\d{2}$/.test(expires) ? expires : null, created_by: me.id })
    .select("id")
    .single();
  if (error || !data) return fail(error);
  const { data: people } = await db.from("profiles").select("id").eq("active", true);
  await notify((people ?? []).map((p) => p.id as string), { category: "system", title: `New announcement: ${title}`, body: body.slice(0, 140), href: "/announcements" }, me.id);
  revalidatePath("/announcements");
  return { ok: true, message: "Announcement posted." };
}

export async function deleteAnnouncement(id: string): Promise<ActionState> {
  const me = await getProfile();
  if (!me || !canPost(me)) return { ok: false, message: "Not allowed." };
  const { error } = await createAdminClient().from("announcements").delete().eq("id", id);
  if (error) return fail(error);
  revalidatePath("/announcements");
  return { ok: true, message: "Deleted." };
}

export async function togglePin(id: string, pinned: boolean): Promise<ActionState> {
  const me = await getProfile();
  if (!me || !canPost(me)) return { ok: false, message: "Not allowed." };
  const { error } = await createAdminClient().from("announcements").update({ pinned }).eq("id", id);
  if (error) return fail(error);
  revalidatePath("/announcements");
  return { ok: true, message: "Saved." };
}

export async function markRead(id: string): Promise<ActionState> {
  const me = await getProfile();
  if (!me) return { ok: false, message: "Sign in again." };
  const { error } = await createAdminClient().from("announcement_reads").upsert({ announcement_id: id, user_id: me.id }, { onConflict: "announcement_id,user_id" });
  if (error) return fail(error);
  revalidatePath("/announcements");
  return { ok: true, message: "Marked as read." };
}

export async function toggleReaction(id: string, emoji: string): Promise<ActionState> {
  const me = await getProfile();
  if (!me) return { ok: false, message: "Sign in again." };
  if (!(REACTIONS as readonly string[]).includes(emoji)) return { ok: false, message: "Unknown reaction." };
  const db = createAdminClient();
  const { data } = await db.from("announcement_reactions").select("emoji").match({ announcement_id: id, user_id: me.id, emoji }).maybeSingle();
  const { error } = data
    ? await db.from("announcement_reactions").delete().match({ announcement_id: id, user_id: me.id, emoji })
    : await db.from("announcement_reactions").insert({ announcement_id: id, user_id: me.id, emoji });
  if (error) return fail(error);
  revalidatePath("/announcements");
  return { ok: true, message: "Saved." };
}

/** My own birthday, shown to colleagues as day and month only. */
export async function saveBirthday(_prev: ActionState, form: FormData): Promise<ActionState> {
  const me = await getProfile();
  if (!me) return { ok: false, message: "Sign in again." };
  const raw = String(form.get("birthday") ?? "").trim();
  if (raw && (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || raw >= new Date().toISOString().slice(0, 10)))
    return { ok: false, message: "Enter a valid date of birth." };
  const { error } = await createAdminClient()
    .from("profiles")
    .update({ birthday: raw || null, hide_birthday: form.get("hide") === "on" })
    .eq("id", me.id);
  if (error) return fail(error);
  revalidatePath("/announcements");
  revalidatePath("/settings");
  return { ok: true, message: "Birthday saved." };
}
