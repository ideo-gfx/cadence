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
