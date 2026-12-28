// Check-in / check-out records (migration 0020). Times are shown in IST.
import { TEAM_TIME_ZONE } from "@/lib/workday";

export type Punch = {
  id: string;
  user_id: string;
  work_date: string;
  check_in_at: string | null;
  check_out_at: string | null;
  work_mode: "office" | "wfh" | "unknown";
  location_status: "ok" | "denied" | "unavailable";
  distance_m: number | null;
  accuracy_m: number | null;
  place: string | null;
  /** Migration 0045: where they checked out. Missing before it runs. */
  out_location_status?: "ok" | "denied" | "unavailable" | null;
  out_work_mode?: "office" | "wfh" | "unknown" | null;
  out_distance_m?: number | null;
  out_place?: string | null;
  /** Migration 0030. Missing before it runs. */
  break_minutes?: number;
  on_break_since?: string | null;
  break_kind?: "lunch" | "short" | "personal" | null;
  regularised: boolean;
};

export type AttendanceSettings = {
  office_name: string;
  office_lat: number | null;
  office_lng: number | null;
  radius_m: number;
  shift_start: string; // "10:00:00"
  shift_end: string;
  grace_min: number;
};

export type Regularisation = {
  id: string;
  user_id: string;
  work_date: string;
  kind: "missing_in" | "missing_out" | "wrong_mode" | "other";
  req_in: string | null;
  req_out: string | null;
  req_mode: "office" | "wfh" | null;
  reason: string;
  state: "pending" | "approved" | "declined" | "cancelled";
  decision_note: string;
  created_at: string;
};

export const kindLabel = {
  missing_in: "Missing check-in",
  missing_out: "Missing check-out",
  wrong_mode: "Wrong Office / Work from home",
  other: "Other",
} as const;

export const modeLabel = { office: "Office", wfh: "Work from home", unknown: "Location unknown" } as const;

export const fmtTime = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat("en-IN", { timeZone: TEAM_TIME_ZONE, hour: "numeric", minute: "2-digit", hour12: true })
        .format(new Date(iso))
        .toUpperCase()
    : "—";

/** "09:52" style IST clock time of a timestamp, for comparing to the shift. */
export function istMinutes(iso: string) {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: TEAM_TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: false })
    .format(new Date(iso))
    .split(":")
    .map(Number);
  return h * 60 + m;
}

const toMinutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

export const isLate = (p: Punch, s: AttendanceSettings) =>
  !!p.check_in_at && istMinutes(p.check_in_at) > toMinutes(s.shift_start) + s.grace_min;

/** Minutes after the shift start (not counting grace), 0 if on time. */
export const lateByMinutes = (p: Punch, s: AttendanceSettings) =>
  p.check_in_at ? Math.max(0, istMinutes(p.check_in_at) - toMinutes(s.shift_start)) : 0;

/** Hours between check-in and check-out (or now, if still open), minus breaks. */
export function workedHours(p: Punch, now = Date.now()) {
  if (!p.check_in_at) return 0;
  const end = p.check_out_at ? new Date(p.check_out_at).getTime() : now;
  const open = !p.check_out_at && p.on_break_since ? Math.max(0, now - new Date(p.on_break_since).getTime()) : 0;
  const breaks = (p.break_minutes ?? 0) * 60_000 + open;
  return Math.max(0, (end - new Date(p.check_in_at).getTime() - breaks) / 3_600_000);
}

export const breakLabel = { lunch: "Lunch", short: "Tea or short break", personal: "Personal or other" } as const;

export const hm = (h: number) => `${Math.floor(h)}h ${String(Math.round((h % 1) * 60)).padStart(2, "0")}m`;

/** 380 m, or 222 km for long distances. */
export const fmtDistance = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`);

/** Shown wherever the office is named. Fixed: Cadence is only used by IDEO Graphics. */
export const OFFICE_NAME = "IDEO Graphics Office";

/** The kind of approved leave covering a day: "full", "half" or null. Reads leave_requests as the signed-in person. */
/** A full-day leave covering the date, approved or still waiting. Check-in and the timesheet are off on those days. */
export async function fullDayLeaveOn(
  db: { from: (t: string) => any }, // eslint-disable-line @typescript-eslint/no-explicit-any
  userId: string,
  date: string,
): Promise<"approved" | "pending" | null> {
  const { data } = await db
    .from("leave_requests")
    .select("state")
    .eq("user_id", userId)
    .in("state", ["approved", "pending"])
    .eq("half_day", false)
    .lte("starts_on", date)
    .gte("ends_on", date);
  const rows = (data ?? []) as { state: "approved" | "pending" }[];
  if (rows.some((r) => r.state === "approved")) return "approved";
  return rows.length ? "pending" : null;
}

export const onLeaveText = (state: "approved" | "pending", what: "check in" | "fill the timesheet") =>
  state === "approved"
    ? `You are on leave, so you can't ${what}.`
    : `You are on leave (waiting for approval), so you can't ${what}. Cancel the leave request if you're working.`;

/** A half-day leave on the date, approved or still waiting: the timesheet is capped at half a day. */
export async function halfDayLeaveOn(
  db: { from: (t: string) => any }, // eslint-disable-line @typescript-eslint/no-explicit-any
  userId: string,
  date: string,
): Promise<boolean> {
  const { data } = await db
    .from("leave_requests")
    .select("id")
    .eq("user_id", userId)
    .in("state", ["approved", "pending"])
    .eq("half_day", true)
    .lte("starts_on", date)
    .gte("ends_on", date);
  return !!data?.length;
}

export async function approvedLeaveOn(
  db: { from: (t: string) => any }, // eslint-disable-line @typescript-eslint/no-explicit-any
  userId: string,
  date: string,
): Promise<"full" | "half" | null> {
  const { data } = await db
    .from("leave_requests")
    .select("half_day")
    .eq("user_id", userId)
    .eq("state", "approved")
    .lte("starts_on", date)
    .gte("ends_on", date);
  const rows = (data ?? []) as { half_day: boolean }[];
  if (rows.some((r) => !r.half_day)) return "full";
  return rows.length ? "half" : null;
}
