"use server";

import { revalidatePath } from "next/cache";
import { notify } from "@/lib/notify";
import { createClient, getProfile } from "@/lib/supabase/server";
import { vaultNotReady, type BgvStatus, type DisputeStatus, type DocType } from "@/lib/vault";

export type ActionState = { ok: boolean; message: string } | null;
const SETUP = "The vault isn't switched on yet. Run supabase/migrations/0021_documents_vault.sql in the Supabase SQL Editor.";

async function manager() {
  const me = await getProfile();
  if (!me || !(me.is_admin || me.is_hr)) throw new Error("Only HR and admins can change documents.");
  return me;
}
const fail = (e: { message?: string } | unknown): ActionState => ({
  ok: false,
  message: vaultNotReady(e as { message?: string }) ? SETUP : ((e as Error).message ?? "Something went wrong."),
});
const done = (message: string, userId?: string | null): ActionState => {
  revalidatePath("/documents");
  revalidatePath("/documents/me");
  if (userId) revalidatePath(`/documents/${userId}`);
  return { ok: true, message };
};

export type FileMeta = { path: string; name: string; mime: string; size: number };

export async function addDocument(
  userId: string | null,
  input: { doc_type: DocType; title: string; expiry_on: string; file: FileMeta },
): Promise<ActionState> {
  try {
    const me = await manager();
    if (!input.title.trim()) return { ok: false, message: "Give the document a title." };
    const supabase = await createClient();
    const { error } = await supabase.from("vault_documents").insert({
      user_id: userId,
      doc_type: userId ? input.doc_type : "policy",
      title: input.title.trim(),
      expiry_on: input.expiry_on || null,
      storage_path: input.file.path,
      file_name: input.file.name,
      mime_type: input.file.mime,
      size_bytes: input.file.size,
      uploaded_by: me.id,
    });
    if (error) return fail(error);
    return done("Document added.", userId);
  } catch (e) {
    return fail(e);
  }
}

export async function removeDocument(id: string): Promise<ActionState> {
  try {
    await manager();
    const supabase = await createClient();
    const { data } = await supabase.from("vault_documents").select("storage_path, user_id").eq("id", id).maybeSingle();
    const { error } = await supabase.from("vault_documents").delete().eq("id", id);
    if (error) return fail(error);
    if (data?.storage_path) await supabase.storage.from("vault").remove([data.storage_path]);
    return done("Document removed.", data?.user_id);
  } catch (e) {
    return fail(e);
  }
}

export async function saveEntry(
  userId: string,
  input: { kind: "education" | "experience"; title: string; org: string; started_on: string; ended_on: string; file: FileMeta | null },
): Promise<ActionState> {
  try {
    const me = await manager();
    if (!input.title.trim() || !input.org.trim()) return { ok: false, message: "Fill in both the name and the place." };
    if (input.started_on && input.ended_on && input.ended_on < input.started_on) return { ok: false, message: "The end date is before the start date." };
    const supabase = await createClient();
    const { error } = await supabase.from("vault_entries").insert({
      user_id: userId,
      kind: input.kind,
      title: input.title.trim(),
      org: input.org.trim(),
      started_on: input.started_on || null,
      ended_on: input.ended_on || null,
      storage_path: input.file?.path ?? null,
      file_name: input.file?.name ?? null,
      created_by: me.id,
    });
    if (error) return fail(error);
    return done(input.kind === "education" ? "Education added." : "Experience added.", userId);
  } catch (e) {
    return fail(e);
  }
}

export async function removeEntry(id: string): Promise<ActionState> {
  try {
    await manager();
    const supabase = await createClient();
    const { data } = await supabase.from("vault_entries").select("storage_path, user_id").eq("id", id).maybeSingle();
    const { error } = await supabase.from("vault_entries").delete().eq("id", id);
    if (error) return fail(error);
    if (data?.storage_path) await supabase.storage.from("vault").remove([data.storage_path]);
    return done("Entry removed.", data?.user_id);
  } catch (e) {
    return fail(e);
  }
}

export async function raiseDispute(ref: { kind: "document" | "entry" | "bgv" | "other"; id: string | null; label: string }, message: string): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Sign in again." };
    if (!message.trim()) return { ok: false, message: "Tell HR what is wrong." };
    const supabase = await createClient();
    const { error } = await supabase.from("vault_disputes").insert({
      user_id: me.id,
      ref_kind: ref.kind,
      ref_id: ref.id,
      ref_label: ref.label,
      message: message.trim(),
    });
    if (error) return fail(error);
    return done("Sent to HR.");
  } catch (e) {
    return fail(e);
  }
}

export async function updateDispute(id: string, status: DisputeStatus, note: string): Promise<ActionState> {
  try {
    const me = await manager();
    const supabase = await createClient();
    const { error } = await supabase
      .from("vault_disputes")
      .update({
        status,
        hr_note: note.trim(),
        resolved_by: status === "resolved" ? me.id : null,
        resolved_at: status === "resolved" ? new Date().toISOString() : null,
      })
      .eq("id", id);
    if (error) return fail(error);
    return done("Dispute updated.");
  } catch (e) {
    return fail(e);
  }
}

export async function setBgv(userId: string, status: BgvStatus, note: string): Promise<ActionState> {
  try {
    const me = await manager();
    const supabase = await createClient();
    const { error } = await supabase
      .from("bgv_status")
      .upsert({ user_id: userId, status, note: note.trim(), updated_by: me.id, updated_at: new Date().toISOString() });
    if (error) return fail(error);
    if (status === "success" || status === "failed") {
      await notify([userId], {
        category: "documents",
        title: status === "success" ? "Your background verification is complete" : "Background verification: please speak to HR",
        href: "/documents/me",
      }, me.id);
    }
    revalidatePath("/home");
    revalidatePath(`/documents/${userId}/joining`);
    return done("Background verification updated.", userId);
  } catch (e) {
    return fail(e);
  }
}
