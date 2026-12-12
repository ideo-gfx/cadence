"use server";

import { revalidatePath } from "next/cache";
import { createClient, getProfile } from "@/lib/supabase/server";

export type Result = { ok: boolean; message: string };
export type ActionState = Result | null;

const done = () => revalidatePath("/checkin");

export async function checkIn(input: { lat?: number; lng?: number; accuracy?: number; location: "ok" | "denied" | "unavailable" }): Promise<Result> {
  if (!(await getProfile())) return { ok: false, message: "Your session ended. Sign in again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("check_in", {
    p_lat: input.lat ?? null,
    p_lng: input.lng ?? null,
    p_accuracy: input.accuracy ?? null,
    p_location: input.location,
  });
  if (error) return { ok: false, message: error.message };
  done();
  return { ok: true, message: "Checked in." };
}

export async function checkOut(): Promise<Result> {
  if (!(await getProfile())) return { ok: false, message: "Your session ended. Sign in again." };
  const { error } = await (await createClient()).rpc("check_out");
  if (error) return { ok: false, message: error.message };
  done();
  return { ok: true, message: "Checked out." };
}

export async function requestRegularisation(_prev: ActionState, form: FormData): Promise<ActionState> {
  if (!(await getProfile())) return { ok: false, message: "Your session ended. Sign in again." };
  const time = (k: string) => String(form.get(k) ?? "") || null;
  const { error } = await (await createClient()).rpc("request_regularisation", {
    p_date: String(form.get("date") ?? ""),
    p_kind: String(form.get("kind") ?? "other"),
    p_in: time("req_in"),
    p_out: time("req_out"),
    p_mode: String(form.get("mode") ?? ""),
    p_reason: String(form.get("reason") ?? ""),
  });
  if (error) return { ok: false, message: error.message };
  done();
  return { ok: true, message: "Sent for approval." };
}

export async function cancelRegularisation(id: string): Promise<Result> {
  const { error } = await (await createClient()).rpc("cancel_regularisation", { p_id: id });
  if (error) return { ok: false, message: error.message };
  done();
  return { ok: true, message: "Cancelled." };
}

export async function decideRegularisation(id: string, approve: boolean, note: string): Promise<Result> {
  const { error } = await (await createClient()).rpc("decide_regularisation", { p_id: id, p_approve: approve, p_note: note });
  if (error) return { ok: false, message: error.message };
  done();
  return { ok: true, message: approve ? "Approved." : "Sent back." };
}

export async function saveOffice(_prev: ActionState, form: FormData): Promise<ActionState> {
  const me = await getProfile();
  if (!me || !(me.is_admin || me.is_hr)) return { ok: false, message: "Only HR and admins can change this." };
  const num = (k: string) => Number(String(form.get(k) ?? "").trim());
  const lat = num("lat"), lng = num("lng");
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180)
    return { ok: false, message: "Enter a valid latitude and longitude." };
  const { error } = await (await createClient())
    .from("attendance_settings")
    .update({
      office_name: String(form.get("name") ?? "Office").trim() || "Office",
      office_lat: lat,
      office_lng: lng,
      radius_m: Math.round(num("radius")),
      grace_min: Math.round(num("grace")),
      shift_start: String(form.get("shift_start") || "10:00"),
      shift_end: String(form.get("shift_end") || "18:00"),
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1);
  if (error) return { ok: false, message: error.message };
  done();
  return { ok: true, message: "Saved." };
}
