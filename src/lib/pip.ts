import type { Profile } from "@/lib/supabase/server";

export type PipStatus = "draft" | "awaiting_leadership" | "awaiting_acceptance" | "accepted" | "on_track" | "at_risk" | "completed";
export type ItemStatus = "not_started" | "in_progress" | "blocked" | "done";
export type CheckIn = "weekly" | "fortnightly" | "monthly" | "custom";
export type ConcernKind = "medical" | "personal" | "other";
export type ConcernStatus = "pending_manager" | "pending_leadership" | "approved" | "rejected_by_manager" | "rejected_by_leadership";

export type Pip = {
  id: string; number: number; title?: string; employee_id: string; manager_id: string | null;
  start_date: string; end_date: string; check_in: CheckIn; check_in_days?: number[]; reason: string;
  status: PipStatus; leadership_note?: string; accepted_at: string | null; created_at: string; updated_at: string;
};
export type PipGoal = { id: string; pip_id: string; position: number; text: string; status: ItemStatus };
export type PipDeliverable = { id: string; pip_id: string; position: number; name: string; description: string; due_date: string | null; status: ItemStatus };
export type PipNote = { id: string; pip_id: string; author_id: string | null; kind: "note" | "activity"; body: string; created_at: string };
export type Concern = {
  id: string; employee_id: string; pip_id: string | null; kind: ConcernKind; body: string; need: string; status: ConcernStatus;
  manager_id: string | null; manager_note: string; manager_decided_at: string | null;
  leadership_id: string | null; leadership_note: string; leadership_decided_at: string | null; created_at: string;
};

export const FULL_NAME = "Performance Improvement Plan (PIP)";
/** The plan's name, or its reference when it was created before titles existed. */
export const pipTitle = (p: { title?: string; number: number }) => p.title?.trim() || pipRef(p.number);
/** "Akshay Ashokan Pothan (Lead of Designs)": the name, plus the job role when there is one. */
export const personLabel = (p: { full_name: string; designation?: string | null }) => (p.designation?.trim() ? `${p.full_name} (${p.designation.trim()})` : p.full_name);
/** "Manager (Role) under the guidance of Leader (Role)" for the agreement and emails. */
export function pipByline(manager: { full_name: string; designation?: string | null } | null, leaders: { full_name: string; designation?: string | null }[]) {
  const m = manager ? personLabel(manager) : "the manager";
  return leaders.length ? `${m} under the guidance of ${leaders.map(personLabel).join(" and ")}` : m;
}
export const pipRef = (n: number) => `PIP-${String(n).padStart(4, "0")}`;

export const statusLabel: Record<PipStatus, string> = {
  draft: "Draft", awaiting_leadership: "Awaiting leadership approval", awaiting_acceptance: "Awaiting acceptance", accepted: "Accepted", on_track: "On track", at_risk: "At risk", completed: "Completed",
};
export const statusTone = { draft: "neutral", awaiting_leadership: "warning", awaiting_acceptance: "warning", accepted: "info", on_track: "success", at_risk: "danger", completed: "primary" } as const;
export const statuses = Object.keys(statusLabel) as PipStatus[];
/** Statuses a manager can set by hand once the plan is live. */
export const managerStatuses: PipStatus[] = ["accepted", "on_track", "at_risk", "completed"];

export const itemLabel: Record<ItemStatus, string> = { not_started: "Not started", in_progress: "In progress", blocked: "Blocked", done: "Done" };
export const itemTone = { not_started: "neutral", in_progress: "info", blocked: "danger", done: "success" } as const;

/** Tinted box and dot colours for the status dropdowns. */
export const toneBox = {
  neutral: { box: "bg-subtle text-fg-secondary", text: "text-muted" },
  info: { box: "bg-info/15 text-info", text: "text-info" },
  success: { box: "bg-success/12 text-success", text: "text-success" },
  warning: { box: "bg-warning/15 text-warning", text: "text-warning" },
  danger: { box: "bg-danger/12 text-danger", text: "text-danger" },
  primary: { box: "bg-primary-light text-brand-fg", text: "text-brand-fg" },
} as const;
export const itemStatuses = Object.keys(itemLabel) as ItemStatus[];

export const checkInLabel: Record<CheckIn, string> = { weekly: "Weekly, Fridays", fortnightly: "Every two weeks", monthly: "Monthly", custom: "Custom days" };
/** Weekdays a custom check-in can use (the weekend is a fixed week-off). ISO numbers, 1 = Monday. */
export const WEEKDAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"]] as const;
/** "Mon, Wed, Fri" for a custom plan, otherwise the plain label. */
export function checkInText(p: { check_in: CheckIn; check_in_days?: number[] }): string {
  if (p.check_in !== "custom") return checkInLabel[p.check_in];
  const names = [...(p.check_in_days ?? [])].sort().map((d) => WEEKDAYS.find(([n]) => n === d)?.[1]).filter(Boolean);
  return names.length ? `Every ${names.join(", ")}` : "Custom days";
}
export const checkIns = Object.keys(checkInLabel) as CheckIn[];

export const concernLabel: Record<ConcernKind, string> = { medical: "Medical", personal: "Personal", other: "Other" };
export const concernKinds = Object.keys(concernLabel) as ConcernKind[];
export const concernStatusLabel: Record<ConcernStatus, string> = {
  pending_manager: "With manager", pending_leadership: "With leadership", approved: "Approved", rejected_by_manager: "Rejected by manager", rejected_by_leadership: "Rejected by leadership",
};
export const concernTone = { pending_manager: "warning", pending_leadership: "warning", approved: "success", rejected_by_manager: "neutral", rejected_by_leadership: "neutral" } as const;

/** Everyone except admin and leadership has the PIP & Review section. */
export const hasPipSection = (p: Pick<Profile, "is_admin" | "role">) => !p.is_admin && p.role !== "executive";
export const isLeadership = (p: Pick<Profile, "role">) => p.role === "executive";
/** A manager can create PIPs for their direct reports. */
export const canCreatePip = (p: Pick<Profile, "role" | "is_admin">) => p.role === "manager" && !p.is_admin;

export const pipNotReady = (e: { message?: string } | null | undefined) =>
  !!e?.message && /pip|pips/.test(e.message) && /does not exist|schema cache/.test(e.message);

/** A plan that has been accepted counts as live. */
export const isLive = (s: PipStatus) => s === "accepted" || s === "on_track" || s === "at_risk";

/** The employee only sees a plan once leadership has approved it. */
export const hiddenFromEmployee = (s: PipStatus) => s === "draft" || s === "awaiting_leadership";
