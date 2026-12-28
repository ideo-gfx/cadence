import { formatDay } from "@/lib/workday";

// Leave types and labels. Allowances live in the leave_policy table.

export type LeaveType = "casual" | "sick" | "earned" | "unpaid";
export type LeaveState = "pending" | "approved" | "declined" | "cancelled";

export const LEAVE_TYPES: LeaveType[] = ["casual", "sick", "earned", "unpaid"];

export const leaveTypeLabel: Record<LeaveType, string> = {
  casual: "Casual",
  sick: "Sick",
  earned: "Earned",
  unpaid: "Unpaid",
};

export const leaveStateLabel: Record<LeaveState, string> = {
  pending: "Waiting",
  approved: "Approved",
  declined: "Declined",
  cancelled: "Cancelled",
};

export const formatDays = (n: number) => {
  const v = Number(n);
  return `${Number.isInteger(v) ? v : v.toFixed(1)} day${v === 1 ? "" : "s"}`;
};

/**
 * True when Supabase says a leave table or function doesn't exist, which means
 * migration 0008 hasn't been run (or its API cache hasn't caught up).
 */
export function isMissingSetup(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  return (
    ["PGRST202", "PGRST205", "42P01", "42883"].includes(error.code ?? "") ||
    /schema cache|does not exist/i.test(error.message ?? "")
  );
}

export const SETUP_MESSAGE =
  "Leave isn't switched on yet. An admin needs to run supabase/migrations/0008_leave.sql once in the Supabase SQL Editor.";

/** The leave year starts in January (migration 0047). Must match public.leave_year_start_month(). */
export const LEAVE_YEAR_START_MONTH = 1;

/** The leave year a date falls in, named by the calendar year it starts in. */
export function leaveYearOf(date: string) {
  const y = Number(date.slice(0, 4));
  return Number(date.slice(5, 7)) >= LEAVE_YEAR_START_MONTH ? y : y - 1;
}

const pad = (n: number) => String(n).padStart(2, "0");
export const leaveYearStarts = (y: number) => `${y}-${pad(LEAVE_YEAR_START_MONTH)}-01`;

/** "Jan 2027 to Dec 2027". */
export function leaveYearLabel(y: number) {
  const fmt = (date: string) =>
    new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  const end = new Date(Date.UTC(y + 1, LEAVE_YEAR_START_MONTH - 1, 1) - 86400000).toISOString().slice(0, 10);
  return `${fmt(leaveYearStarts(y))} to ${fmt(end)}`;
}

export type AdjustmentKind = "opening" | "carry_forward" | "encashment" | "correction";
export const adjustmentKindLabel: Record<AdjustmentKind, string> = {
  opening: "Opening balance",
  carry_forward: "Carried forward",
  encashment: "Encashed",
  correction: "Correction",
};

/** "Mon, 14 Dec" or "Mon, 14 Dec to Wed, 16 Dec". A plain function, so server and client screens can both use it. */
export function dateRange(r: { startsOn: string; endsOn: string; halfDay: boolean }) {
  if (r.startsOn === r.endsOn) return `${formatDay(r.startsOn)}${r.halfDay ? " (half day)" : ""}`;
  return `${formatDay(r.startsOn)} to ${formatDay(r.endsOn)}`;
}
