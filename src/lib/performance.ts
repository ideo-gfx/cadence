import type { Profile } from "@/lib/supabase/server";

export type Stage = "goals" | "self" | "manager" | "leadership" | "shared";
export type GoalStatus = "not_started" | "on_track" | "at_risk" | "done";
export type Suggestion = "none" | "increment" | "promotion" | "pip";

export type Cycle = { id: string; name: string; start_date: string; end_date: string; stage: Stage; created_by: string | null; created_at: string };
export type Review = {
  id: string; cycle_id: string; employee_id: string; manager_id: string | null; goals_only: boolean; goals_approved_at: string | null;
  self_rating: number | null; self_comment: string; self_done_at: string | null;
  ratings: Record<string, number>; overall: number | null; manager_comment: string; suggestion: Suggestion; manager_done_at: string | null;
  approved_at: string | null; approved_by: string | null; leadership_note: string;
};
export type Goal = { id: string; review_id: string; position: number; title: string; category: string; weight: number; progress: number; status: GoalStatus; kpi: boolean; manager_note: string };

export const STAGES: Stage[] = ["goals", "self", "manager", "leadership", "shared"];
export const stageLabel: Record<Stage, string> = { goals: "Goals", self: "Self review", manager: "Manager review", leadership: "Leadership", shared: "Shared" };
export const nextStage = (s: Stage): Stage | null => STAGES[STAGES.indexOf(s) + 1] ?? null;

export const goalLabel: Record<GoalStatus, string> = { not_started: "Not started", on_track: "On track", at_risk: "At risk", done: "Done" };
export const goalTone = { not_started: "neutral", on_track: "success", at_risk: "danger", done: "primary" } as const;
export const goalStatuses = Object.keys(goalLabel) as GoalStatus[];

export const CATEGORIES = [["delivery", "Delivery"], ["quality", "Quality"], ["skill", "Skill"], ["growth", "Growth"]] as const;
export const categoryLabel = (c: string) => CATEGORIES.find(([k]) => k === c)?.[1] ?? c;

export const RATING_AREAS = [["goals", "Goals achieved"], ["quality", "Quality of work"], ["ownership", "Ownership"], ["collaboration", "Collaboration"], ["learning", "Learning"]] as const;
export const ratingLabel: Record<number, string> = { 1: "Needs improvement", 2: "Below expectations", 3: "Meets expectations", 4: "Exceeds expectations", 5: "Outstanding" };
export const ratingTone = (n: number) => (n >= 4 ? "success" : n === 3 ? "info" : "danger") as "success" | "info" | "danger";
export const suggestionLabel: Record<Suggestion, string> = { none: "No suggestion", increment: "Increment", promotion: "Promotion", pip: "Performance Improvement Plan" };

export const canRunCycles = (p: Pick<Profile, "is_admin" | "is_hr">) => p.is_admin || p.is_hr;
export const isExec = (p: Pick<Profile, "role">) => p.role === "executive";
export const seesCycles = (p: Pick<Profile, "is_admin" | "is_hr" | "role">) => canRunCycles(p) || isExec(p);
/** Everyone has goals except admin and leadership. */
export const hasGoals = (p: Pick<Profile, "is_admin" | "role">) => !p.is_admin && p.role !== "executive";

export const weightTotal = (g: Pick<Goal, "weight">[]) => g.reduce((s, x) => s + x.weight, 0);
/** Weighted progress across goals (0 to 100). */
export const overallProgress = (g: Pick<Goal, "weight" | "progress">[]) => {
  const w = weightTotal(g);
  return w ? Math.round(g.reduce((s, x) => s + x.weight * x.progress, 0) / w) : g.length ? Math.round(g.reduce((s, x) => s + x.progress, 0) / g.length) : 0;
};
export const perfNotReady = (e: { message?: string } | null | undefined) => !!e?.message && /perf_/.test(e.message) && /does not exist|schema cache/.test(e.message);
export const dayLabel = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));

/** Open in the manager stage, and again for a review leadership has sent back. */
export const managerCanSubmit = (stage: string, r: { manager_done_at: string | null }) =>
  stage === "manager" || (stage === "leadership" && !r.manager_done_at);
