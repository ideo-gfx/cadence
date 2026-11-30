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
