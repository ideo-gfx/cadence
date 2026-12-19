"use server";

import { revalidatePath } from "next/cache";
import { getProfile } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { notify } from "@/lib/notify";
import { SETUP, canManageAssets, companyNotReady, kindLabel, statusLabel, type AssetKind, type AssetStatus } from "@/lib/company";

export type ActionState = { ok: boolean; message: string } | null;
const fail = (e: { message?: string; code?: string } | null | undefined): ActionState => ({
  ok: false,
  message: companyNotReady(e) ? SETUP : e?.code === "23505" ? "That asset tag is already used." : (e?.message ?? "Something went wrong."),
});
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

async function guard() {
  const me = await getProfile();
  if (!me) throw new Error("Sign in again.");
  if (!canManageAssets(me)) throw new Error("Only HR and admin can change the asset register.");
  return me;
}

export async function addAsset(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    await guard();
    const tag = String(form.get("tag") ?? "").trim();
    const name = String(form.get("name") ?? "").trim();
    const kind = String(form.get("kind") ?? "laptop") as AssetKind;
    const purchased = String(form.get("purchased_on") ?? "").trim();
    if (!tag || !name) return { ok: false, message: "Add a tag and a name." };
    if (!(kind in kindLabel)) return { ok: false, message: "Pick a type." };
    const { error } = await createAdminClient().from("assets").insert({
      tag, name, kind, serial: String(form.get("serial") ?? "").trim(), purchased_on: isDate(purchased) ? purchased : null,
    });
    if (error) return fail(error);
    revalidatePath("/assets");
    return { ok: true, message: `${tag} added.` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** Give an asset to a person, or return it to stock when `userId` is empty. */
export async function assignAsset(id: string, userId: string): Promise<ActionState> {
  try {
    await guard();
    const db = createAdminClient();
    const { data: a } = await db.from("assets").select("id, name, tag, assignee_id").eq("id", id).maybeSingle();
    if (!a) return { ok: false, message: "Asset not found." };
    const d = today();
    if (a.assignee_id)
      await db.from("asset_history").update({ returned_on: d }).match({ asset_id: id }).is("returned_on", null);
    if (userId) {
      const { error } = await db.from("assets").update({ assignee_id: userId, status: "assigned", assigned_on: d, acknowledged_at: null }).eq("id", id);
      if (error) return fail(error);
      await db.from("asset_history").insert({ asset_id: id, user_id: userId, assigned_on: d });
      await notify([userId], { category: "system", title: `Asset assigned: ${a.name}`, body: `${a.tag}. Please confirm you received it.`, href: "/assets" });
    } else {
      const { error } = await db.from("assets").update({ assignee_id: null, status: "in_stock", assigned_on: null, acknowledged_at: null }).eq("id", id);
      if (error) return fail(error);
    }
    revalidatePath("/assets");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function setAssetStatus(id: string, status: AssetStatus): Promise<ActionState> {
  try {
    await guard();
    if (!(status in statusLabel) || status === "assigned") return { ok: false, message: "Use Assign to give it to someone." };
    const db = createAdminClient();
    await db.from("asset_history").update({ returned_on: today() }).match({ asset_id: id }).is("returned_on", null);
    const { error } = await db.from("assets").update({ status, assignee_id: null, assigned_on: null, acknowledged_at: null }).eq("id", id);
    if (error) return fail(error);
    revalidatePath("/assets");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** The holder confirms they have the asset. */
export async function acknowledgeAsset(id: string): Promise<ActionState> {
  const me = await getProfile();
  if (!me) return { ok: false, message: "Sign in again." };
  const { error } = await createAdminClient()
    .from("assets").update({ acknowledged_at: new Date().toISOString() }).match({ id, assignee_id: me.id });
  if (error) return fail(error);
  revalidatePath("/assets");
  return { ok: true, message: "Thanks, confirmed." };
}
