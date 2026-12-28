"use server";

import { revalidatePath } from "next/cache";
import { requestLeave } from "@/app/(app)/leave/actions";
import { LEAVE_TYPES, leaveYearOf, type LeaveType } from "@/lib/leave";
import { createClient, getProfile } from "@/lib/supabase/server";
import { fullDayLeaveOn, onLeaveText } from "@/lib/punches";
import { teamToday } from "@/lib/workday";

export type Result = { ok: boolean; message: string };
export type ActionState = Result | null;

const done = () => {
  revalidatePath("/checkin");
  revalidatePath("/home");
};

/** "Muzhappilangad, Kannur" for a point, or null. Only the name is kept, never the coordinates. */
async function placeName(lat: number, lng: number): Promise<string | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&addressdetails=1&lat=${lat}&lon=${lng}`,
      { headers: { "User-Agent": "Cadence-HRMS/1.0", "Accept-Language": "en" }, signal: AbortSignal.timeout(4000), cache: "no-store" },
    );
    if (!res.ok) return null;
    const a = ((await res.json()) as { address?: Record<string, string> }).address ?? {};
    const local = a.suburb || a.neighbourhood || a.village || a.hamlet || a.town || a.city_district || a.city;
    const area = a.city || a.town || a.county || a.state_district || a.district;
    const parts = [local, area && area !== local ? area : null, local ? null : a.state].filter(Boolean);
    return parts.length ? parts.join(", ") : null;
  } catch {
    return null;
  }
}

export async function checkIn(input: { lat?: number; lng?: number; accuracy?: number; location: "ok" | "denied" | "unavailable" }): Promise<Result> {
  if (!(await getProfile())) return { ok: false, message: "Your session ended. Sign in again." };
  const supabase = await createClient();
  const me = await getProfile();
  const leave = me ? await fullDayLeaveOn(supabase, me.id, teamToday()) : null;
  if (leave) return { ok: false, message: onLeaveText(leave, "check in") };
  const place =
    input.location === "ok" && input.lat != null && input.lng != null ? await placeName(input.lat, input.lng) : null;
  const args = {
    p_lat: input.lat ?? null,
    p_lng: input.lng ?? null,
    p_accuracy: input.accuracy ?? null,
    p_location: input.location,
  };
  let { error } = await supabase.rpc("check_in", { ...args, p_place: place });
  // Migration 0024 not run yet: check in without the place name.
  if (error && /p_place|check_in\(/.test(error.message)) ({ error } = await supabase.rpc("check_in", args));
  if (error) return { ok: false, message: error.message };
  done();
  return { ok: true, message: "Checked in." };
}

/** Fills in the location of today's check-in when it wasn't shared at the time. */
export async function markLocation(input: { lat: number; lng: number; accuracy?: number }): Promise<Result> {
  if (!(await getProfile())) return { ok: false, message: "Your session ended. Sign in again." };
  const place = await placeName(input.lat, input.lng);
  const { error } = await (await createClient()).rpc("mark_location", {
    p_lat: input.lat,
    p_lng: input.lng,
    p_accuracy: input.accuracy ?? null,
    p_place: place,
  });
  if (error) return { ok: false, message: /mark_location/.test(error.message) ? "Marking location isn't switched on yet. Ask an admin to run migration 0044." : error.message };
  done();
  return { ok: true, message: "Location marked." };
}

export type PlaceInput = { lat?: number; lng?: number; accuracy?: number; location: "ok" | "denied" | "unavailable" };

export async function checkOut(input?: PlaceInput): Promise<Result> {
  if (!(await getProfile())) return { ok: false, message: "Your session ended. Sign in again." };
  const supabase = await createClient();
  let { error } = input
    ? await supabase.rpc("check_out", {
        p_lat: input.lat ?? null,
        p_lng: input.lng ?? null,
        p_accuracy: input.accuracy ?? null,
        p_location: input.location,
        p_place: input.location === "ok" && input.lat != null && input.lng != null ? await placeName(input.lat, input.lng) : null,
      })
    : await supabase.rpc("check_out");
  // Migration 0045 not run yet: check out without the location.
  if (error && input && /p_lat|p_location|check_out\(/.test(error.message)) ({ error } = await supabase.rpc("check_out"));
  if (error) return { ok: false, message: error.message };
  done();
  return { ok: true, message: "Checked out." };
}

export async function startBreak(kind: "lunch" | "short" | "personal"): Promise<Result> {
  if (!(await getProfile())) return { ok: false, message: "Your session ended. Sign in again." };
  const { error } = await (await createClient()).rpc("start_break", { p_kind: kind });
  if (error) return { ok: false, message: /start_break/.test(error.message) ? "Breaks aren't switched on yet. Ask an admin to run migration 0030." : error.message };
  done();
  return { ok: true, message: "Break started." };
}

export async function endBreak(): Promise<Result> {
  if (!(await getProfile())) return { ok: false, message: "Your session ended. Sign in again." };
  const { error } = await (await createClient()).rpc("end_break");
  if (error) return { ok: false, message: error.message };
  done();
  return { ok: true, message: "Welcome back." };
}

/** Days left of each leave type this leave year, for the early check-out offer. null = no limit. */
export async function leaveLeft(): Promise<Partial<Record<LeaveType, number | null>>> {
  const me = await getProfile();
  if (!me) return {};
  const supabase = await createClient();
  const year = leaveYearOf(teamToday());
  const out: Partial<Record<LeaveType, number | null>> = {};
  await Promise.all(
    LEAVE_TYPES.map(async (t) => {
      const { data, error } = await supabase.rpc("leave_left", { p_user: me.id, p_type: t, p_year: year });
      if (!error) out[t] = data === null ? null : Number(data);
    }),
  );
  return out;
}

/** Leaving early: book a half-day leave for today, then check out. If the leave is refused, nothing else happens. */
export async function checkOutWithHalfDay(type: LeaveType, where?: PlaceInput): Promise<Result> {
  if (!(await getProfile())) return { ok: false, message: "Your session ended. Sign in again." };
  const form = new FormData();
  form.set("leave_type", type);
  form.set("starts_on", teamToday());
  form.set("half_day", "on");
  form.set("reason", "Left early (half day), applied at check-out");
  const leave = await requestLeave(null, form);
  if (!leave?.ok) return { ok: false, message: leave?.message ?? "Couldn't apply the leave." };
  const out = await checkOut(where);
  return out.ok ? { ok: true, message: `${leave.message} Checked out.` } : { ok: false, message: `Leave sent, but check-out failed: ${out.message}` };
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
      office_name: "IDEO Graphics Office",
      office_lat: lat,
      office_lng: lng,
      radius_m: Math.round(num("radius")),
      grace_min: Math.round(num("grace")),
      shift_start: String(form.get("shift_start") || "10:00"),
      shift_end: String(form.get("shift_end") || "19:00"),
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1);
  if (error) return { ok: false, message: error.message };
  done();
  return { ok: true, message: "Saved." };
}
