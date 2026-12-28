"use server";

import { revalidatePath } from "next/cache";
import { getProfile, type Profile } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { notify } from "@/lib/notify";
import {
  CATEGORIES, RATING_AREAS, canRunCycles, goalStatuses, isExec, managerCanSubmit, nextStage, perfNotReady, stageLabel,
  type Cycle, type Goal, type GoalStatus, type Review, type Suggestion,
} from "@/lib/performance";

export type ActionState = { ok: boolean; message: string } | null;
const SETUP = "Performance isn't switched on yet. Run supabase/migrations/0040_performance.sql in the Supabase SQL Editor.";
const fail = (e: unknown): ActionState => ({ ok: false, message: perfNotReady(e as { message?: string }) ? SETUP : ((e as Error).message ?? "Something went wrong.") });
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
type Db = ReturnType<typeof createAdminClient>;

async function load(db: Db, reviewId: string) {
  const [{ data: r }, ] = await Promise.all([db.from("perf_reviews").select("*").eq("id", reviewId).maybeSingle()]);
  const review = r as Review | null;
  if (!review) return null;
  const { data: c } = await db.from("perf_cycles").select("*").eq("id", review.cycle_id).maybeSingle();
  return { review, cycle: c as Cycle };
}
const done = (id?: string) => { revalidatePath("/performance"); revalidatePath("/performance/cycles"); if (id) revalidatePath(`/performance/${id}`); };
// Never your own review, even as your manager's backup approver.
const isMyManager = (me: Profile, r: Review) => r.employee_id !== me.id && (r.manager_id === me.id || me.backup_for.includes(r.manager_id ?? ""));

/** HR opens a cycle for everyone except admin and leadership. */
export async function createCycle(input: { name: string; start: string; end: string }): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me || !canRunCycles(me)) return { ok: false, message: "Only HR can open a cycle." };
    const name = input.name.trim();
    if (!name) return { ok: false, message: "Give the cycle a name." };
    if (!isoDate.test(input.start) || !isoDate.test(input.end) || input.end < input.start) return { ok: false, message: "Pick a start date and an end date after it." };
    const db = createAdminClient();
    const { data: cycle, error } = await db.from("perf_cycles").insert({ name, start_date: input.start, end_date: input.end, created_by: me.id }).select("*").single();
    if (error) return fail(error);
    const { data: people } = await db.from("profiles").select("id, manager_id, role, is_admin, is_intern").eq("active", true);
    const eligible = (people ?? []).filter((p) => !p.is_admin && p.role !== "executive");
    if (eligible.length) {
      const { error: e2 } = await db.from("perf_reviews").insert(eligible.map((p) => ({ cycle_id: cycle.id, employee_id: p.id, manager_id: p.manager_id, goals_only: !!p.is_intern })));
      if (e2) return fail(e2);
    }
    await notify(eligible.map((p) => p.id as string), { category: "system", title: `${name}: set your goals`, body: "A new appraisal cycle is open. Add your goals for your manager to approve.", href: "/performance" });
    done();
    return { ok: true, message: `Opened ${name} for ${eligible.length} people.` };
  } catch (e) { return fail(e); }
}

/** HR moves the whole cycle to its next stage and tells the people who act next. */
export async function advanceCycle(cycleId: string): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me || !canRunCycles(me)) return { ok: false, message: "Only HR can move a cycle on." };
    const db = createAdminClient();
    const { data } = await db.from("perf_cycles").select("*").eq("id", cycleId).maybeSingle();
    const cycle = data as Cycle | null;
    if (!cycle) return { ok: false, message: "Cycle not found." };
    const next = nextStage(cycle.stage);
    if (!next) return { ok: false, message: "This cycle is already shared." };
    const { data: rs } = await db.from("perf_reviews").select("*").eq("cycle_id", cycleId);
    const reviews = (rs ?? []) as Review[];
    if (next === "shared" && !reviews.some((r) => r.approved_at)) return { ok: false, message: "Leadership has not approved any review yet." };
    const pending = next === "shared" ? reviews.filter((r) => !r.goals_only && !r.approved_at && r.leadership_note).length : 0;
    if (pending) return { ok: false, message: `${pending} review${pending === 1 ? " was" : "s were"} sent back and still need approval.` };
    const { error } = await db.from("perf_cycles").update({ stage: next }).eq("id", cycleId);
    if (error) return fail(error);
    if (next === "self") await notify(reviews.filter((r) => !r.goals_only).map((r) => r.employee_id), { category: "system", title: `${cycle.name}: self review is open`, body: "Rate your own work and add a short comment.", href: "/performance" });
    if (next === "manager") await notify([...new Set(reviews.filter((r) => !r.goals_only).map((r) => r.manager_id))], { category: "system", title: `${cycle.name}: manager reviews are open`, body: "Review your direct reports.", href: "/performance" });
    if (next === "leadership") {
      const { data: lead } = await db.from("profiles").select("id").eq("role", "executive").eq("active", true);
      await notify((lead ?? []).map((p) => p.id as string), { category: "system", title: `${cycle.name}: reviews wait for you`, body: "Approve the ratings before they are shared.", href: "/performance/cycles" });
    }
    if (next === "shared") await notify(reviews.filter((r) => r.approved_at).map((r) => r.employee_id), { category: "system", title: `${cycle.name}: your review is ready`, body: "See your rating and feedback.", href: "/performance" });
    done();
    return { ok: true, message: `Moved to ${stageLabel[next]}.` };
  } catch (e) { return fail(e); }
}

export async function addGoal(reviewId: string, input: { title: string; category: string; weight: number; kpi: boolean }): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Sign in again." };
    const db = createAdminClient();
    const l = await load(db, reviewId);
    if (!l) return { ok: false, message: "Review not found." };
    const mine = l.review.employee_id === me.id;
    if (!mine && !isMyManager(me, l.review)) return { ok: false, message: "You can't edit these goals." };
    if (l.review.goals_approved_at) return { ok: false, message: "Goals are approved and locked." };
    if (l.cycle.stage !== "goals") return { ok: false, message: "Goal setting is over for this cycle." };
    const title = input.title.trim();
    if (!title) return { ok: false, message: "Write the goal." };
    if (title.length > 200) return { ok: false, message: "Keep the goal under 200 characters." };
    const weight = Math.round(input.weight);
    if (!(weight >= 0 && weight <= 100)) return { ok: false, message: "Weight is between 0 and 100." };
    const category = CATEGORIES.some(([k]) => k === input.category) ? input.category : "delivery";
    const { count } = await db.from("perf_goals").select("id", { count: "exact", head: true }).eq("review_id", reviewId);
    if ((count ?? 0) >= 8) return { ok: false, message: "That is enough goals. Keep to 8 or fewer." };
    const { error } = await db.from("perf_goals").insert({ review_id: reviewId, position: count ?? 0, title, category, weight, kpi: !!input.kpi });
    if (error) return fail(error);
    if (!mine) await notify([l.review.employee_id], { category: "system", title: "Your manager added a goal", body: title, href: "/performance" });
    done(reviewId);
    return { ok: true, message: "Goal added." };
  } catch (e) { return fail(e); }
}

export async function removeGoal(goalId: string): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Sign in again." };
    const db = createAdminClient();
    const { data: g } = await db.from("perf_goals").select("*").eq("id", goalId).maybeSingle();
    if (!g) return { ok: false, message: "Goal not found." };
    const l = await load(db, (g as Goal).review_id);
    if (!l || (l.review.employee_id !== me.id && !isMyManager(me, l.review))) return { ok: false, message: "You can't edit these goals." };
    if (l.review.goals_approved_at) return { ok: false, message: "Goals are approved and locked." };
    const { error } = await db.from("perf_goals").delete().eq("id", goalId);
    if (error) return fail(error);
    done(l.review.id);
    return { ok: true, message: "Goal removed." };
  } catch (e) { return fail(e); }
}

/** The employee reports progress and status. The manager can also add a note. */
export async function updateGoal(goalId: string, input: { progress?: number; status?: GoalStatus; note?: string }): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Sign in again." };
    const db = createAdminClient();
    const { data: g } = await db.from("perf_goals").select("*").eq("id", goalId).maybeSingle();
    if (!g) return { ok: false, message: "Goal not found." };
    const l = await load(db, (g as Goal).review_id);
    if (!l) return { ok: false, message: "Review not found." };
    const mine = l.review.employee_id === me.id;
    const mgr = isMyManager(me, l.review);
    if (!mine && !mgr) return { ok: false, message: "You can't edit these goals." };
    if (l.cycle.stage === "shared") return { ok: false, message: "This cycle is closed." };
    if (!l.review.goals_approved_at && input.note !== undefined) return { ok: false, message: "Approve the goals before adding notes." };
    const patch: Record<string, unknown> = {};
    if (input.progress !== undefined) {
      if (!mine) return { ok: false, message: "Only the employee updates progress." };
      const p = Math.round(input.progress);
      if (!(p >= 0 && p <= 100)) return { ok: false, message: "Progress is between 0 and 100." };
      patch.progress = p;
      if (p === 100 && !input.status) patch.status = "done";
    }
    if (input.status !== undefined) {
      if (!goalStatuses.includes(input.status)) return { ok: false, message: "Unknown status." };
      patch.status = input.status;
    }
    if (input.note !== undefined) {
      if (!mgr) return { ok: false, message: "Only the manager adds notes." };
      patch.manager_note = input.note.trim().slice(0, 500);
    }
    if (Object.keys(patch).length === 0) return { ok: true, message: "Nothing to save." };
    const { error } = await db.from("perf_goals").update(patch).eq("id", goalId);
    if (error) return fail(error);
    if (input.note !== undefined && input.note.trim()) await notify([l.review.employee_id], { category: "system", title: "Your manager left a goal note", body: (g as Goal).title, href: "/performance" });
    done(l.review.id);
    return { ok: true, message: "Saved." };
  } catch (e) { return fail(e); }
}

export async function approveGoals(reviewId: string): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Sign in again." };
    const db = createAdminClient();
    const l = await load(db, reviewId);
    if (!l || !isMyManager(me, l.review)) return { ok: false, message: "Only the manager approves goals." };
    if (l.cycle.stage !== "goals") return { ok: false, message: "Goal setting is over for this cycle." };
    const { data: gs } = await db.from("perf_goals").select("weight").eq("review_id", reviewId);
    const goals = (gs ?? []) as { weight: number }[];
    if (goals.length === 0) return { ok: false, message: "Add at least one goal first." };
    const total = goals.reduce((s, g) => s + g.weight, 0);
    if (total !== 100) return { ok: false, message: `Weights add up to ${total}%. They must total 100%.` };
    const { error } = await db.from("perf_reviews").update({ goals_approved_at: new Date().toISOString() }).eq("id", reviewId);
    if (error) return fail(error);
    await notify([l.review.employee_id], { category: "system", title: "Your goals are approved", body: `${l.cycle.name}: update your progress as you go.`, href: "/performance" });
    done(reviewId);
    return { ok: true, message: "Goals approved." };
  } catch (e) { return fail(e); }
}

export async function submitSelf(reviewId: string, input: { rating: number; comment: string }): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Sign in again." };
    const db = createAdminClient();
    const l = await load(db, reviewId);
    if (!l || l.review.employee_id !== me.id) return { ok: false, message: "This isn't your review." };
    if (l.review.goals_only) return { ok: false, message: "Interns have goals only." };
    if (l.cycle.stage !== "self") return { ok: false, message: "Self review is not open." };
    if (!(Number.isInteger(input.rating) && input.rating >= 1 && input.rating <= 5)) return { ok: false, message: "Pick a rating from 1 to 5." };
    const { error } = await db.from("perf_reviews").update({ self_rating: input.rating, self_comment: input.comment.trim().slice(0, 2000), self_done_at: new Date().toISOString() }).eq("id", reviewId);
    if (error) return fail(error);
    done(reviewId);
    return { ok: true, message: "Self review saved." };
  } catch (e) { return fail(e); }
}

export async function submitManager(reviewId: string, input: { ratings: Record<string, number>; overall: number; comment: string; suggestion: Suggestion }): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Sign in again." };
    const db = createAdminClient();
    const l = await load(db, reviewId);
    if (!l || !isMyManager(me, l.review)) return { ok: false, message: "Only the manager reviews this person." };
    if (l.review.goals_only) return { ok: false, message: "Interns have goals only." };
    if (!managerCanSubmit(l.cycle.stage, l.review)) return { ok: false, message: "Manager review is not open." };
    const ratings: Record<string, number> = {};
    for (const [k] of RATING_AREAS) {
      const v = input.ratings[k];
      if (!(Number.isInteger(v) && v >= 1 && v <= 5)) return { ok: false, message: "Rate every area from 1 to 5." };
      ratings[k] = v;
    }
    if (!(Number.isInteger(input.overall) && input.overall >= 1 && input.overall <= 5)) return { ok: false, message: "Pick an overall rating." };
    if (!input.comment.trim()) return { ok: false, message: "Write the overall feedback." };
    const suggestion = (["none", "increment", "promotion", "pip"] as const).includes(input.suggestion) ? input.suggestion : "none";
    const { error } = await db.from("perf_reviews").update({ ratings, overall: input.overall, manager_comment: input.comment.trim().slice(0, 3000), suggestion, manager_done_at: new Date().toISOString() }).eq("id", reviewId);
    if (error) return fail(error);
    if (l.cycle.stage === "leadership") {
      const { data: lead } = await db.from("profiles").select("id").eq("role", "executive").eq("active", true);
      await notify((lead ?? []).map((p) => p.id as string), { category: "system", title: "A sent-back review is ready again", body: l.cycle.name, href: `/performance/${reviewId}` });
    }
    done(reviewId);
    return { ok: true, message: "Sent to leadership." };
  } catch (e) { return fail(e); }
}

export async function leadershipDecision(reviewId: string, approve: boolean, note: string): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me || !isExec(me)) return { ok: false, message: "Only leadership decides." };
    const db = createAdminClient();
    const l = await load(db, reviewId);
    if (!l) return { ok: false, message: "Review not found." };
    if (l.cycle.stage !== "leadership") return { ok: false, message: "Leadership review is not open." };
    if (!l.review.manager_done_at) return { ok: false, message: "The manager has not submitted yet." };
    if (approve) {
      const { error } = await db.from("perf_reviews").update({ approved_at: new Date().toISOString(), approved_by: me.id, leadership_note: note.trim() }).eq("id", reviewId);
      if (error) return fail(error);
    } else {
      if (!note.trim()) return { ok: false, message: "Say what the manager should change." };
      const { error } = await db.from("perf_reviews").update({ manager_done_at: null, approved_at: null, leadership_note: note.trim() }).eq("id", reviewId);
      if (error) return fail(error);
      await notify([l.review.manager_id], { category: "system", title: "A review was sent back", body: "Open it to read leadership's note.", href: `/performance/${reviewId}` });
    }
    done(reviewId);
    return { ok: true, message: approve ? "Approved." : "Sent back to the manager." };
  } catch (e) { return fail(e); }
}
