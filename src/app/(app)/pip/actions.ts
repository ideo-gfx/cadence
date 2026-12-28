"use server";

import { revalidatePath } from "next/cache";
import { getProfile } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { notify } from "@/lib/notify";
import { sendEach, sendEachWithAttachments } from "@/lib/email";
import {
  FULL_NAME, canCreatePip, checkIns, concernKinds, isLeadership, itemStatuses, managerStatuses, pipNotReady, pipRef,
  type CheckIn, type ConcernKind, type ItemStatus, type Pip, type PipDeliverable, type PipGoal, type PipStatus,
} from "@/lib/pip";
import { buildPipAgreement } from "@/lib/pip-pdf";
import { pipAcceptedEmail, pipCreatedEmail } from "@/lib/pip-email";

export type ActionState = { ok: boolean; message: string; id?: string } | null;
const SETUP = "PIP & Review isn't switched on yet. Run supabase/migrations/0034_pip.sql in the Supabase SQL Editor.";
const fail = (e: unknown): ActionState => ({ ok: false, message: pipNotReady(e as { message?: string }) ? SETUP : ((e as Error).message ?? "Something went wrong.") });
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export type PipInput = {
  title: string; employeeId: string; startDate: string; endDate: string; checkIn: CheckIn; checkInDays: number[]; reason: string;
  goals: string[]; deliverables: { name: string; description: string; due: string }[]; draft: boolean;
};

async function loadPip(db: ReturnType<typeof createAdminClient>, id: string) {
  const [{ data: pip, error }, { data: goals }, { data: dels }] = await Promise.all([
    db.from("pips").select("*").eq("id", id).maybeSingle(),
    db.from("pip_goals").select("*").eq("pip_id", id).order("position"),
    db.from("pip_deliverables").select("*").eq("pip_id", id).order("position"),
  ]);
  return { pip: pip as Pip | null, goals: (goals ?? []) as PipGoal[], dels: (dels ?? []) as PipDeliverable[], error };
}

/** Emails the employee that a plan is waiting for them. */
async function emailCreated(db: ReturnType<typeof createAdminClient>, pip: Pip, goals: PipGoal[], dels: PipDeliverable[]) {
  const { data } = await db.from("profiles").select("id, full_name, email").in("id", [pip.employee_id, pip.manager_id].filter(Boolean) as string[]);
  const emp = data?.find((p) => p.id === pip.employee_id);
  const mgr = data?.find((p) => p.id === pip.manager_id);
  if (!emp) return;
  const m = pipCreatedEmail(emp.full_name as string, (mgr?.full_name as string) ?? "Your manager", pip, goals, dels);
  await sendEach([{ to: emp.email as string, ...m }]);
}

/** Tells leadership a new plan is waiting for their approval. */
async function askLeadership(db: ReturnType<typeof createAdminClient>, pip: Pip, byName: string) {
  const { data: lead } = await db.from("profiles").select("id").eq("role", "executive").eq("active", true);
  await notify((lead ?? []).map((p) => p.id as string), {
    category: "system", title: `${byName} sent a PIP for your approval`, body: `${pip.title?.trim() || pipRef(pip.number)}: review it. The employee sees it only after you approve.`, href: `/pip/${pip.id}`,
  });
}

async function announce(db: ReturnType<typeof createAdminClient>, pip: Pip, goals: PipGoal[], dels: PipDeliverable[]) {
  await notify([pip.employee_id], {
    category: "system", title: "Your PIP is ready to review", body: `${FULL_NAME}: review and accept it.`, href: "/pip",
  });
  await emailCreated(db, pip, goals, dels);
}

export async function createPip(input: PipInput): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me || !canCreatePip(me)) return { ok: false, message: "Only a manager can create a PIP." };
    if (!isoDate.test(input.startDate) || !isoDate.test(input.endDate)) return { ok: false, message: "Pick a start and end date." };
    if (input.endDate < input.startDate) return { ok: false, message: "The end date is before the start date." };
    if (!checkIns.includes(input.checkIn)) return { ok: false, message: "Pick how often you will check in." };
    const days = [...new Set(input.checkInDays)].filter((d) => Number.isInteger(d) && d >= 1 && d <= 5).sort();
    if (input.checkIn === "custom" && days.length === 0) return { ok: false, message: "Pick at least one weekday for the check-ins." };
    const title = input.title.trim();
    if (!title) return { ok: false, message: "Give the PIP a title." };
    if (title.length > 120) return { ok: false, message: "Keep the title under 120 characters." };
    const goals = input.goals.map((g) => g.trim()).filter(Boolean);
    const dels = input.deliverables.map((d) => ({ name: d.name.trim(), description: d.description.trim(), due: d.due })).filter((d) => d.name);
    if (goals.length === 0) return { ok: false, message: "Add at least one goal." };
    if (dels.some((d) => d.due && !isoDate.test(d.due))) return { ok: false, message: "A deliverable has a bad due date." };
    const db = createAdminClient();
    const { data: emp } = await db.from("profiles").select("id, manager_id, active").eq("id", input.employeeId).maybeSingle();
    if (!emp || !emp.active || emp.manager_id !== me.id) return { ok: false, message: "Pick one of your direct reports." };
    const { data: open } = await db.from("pips").select("id").eq("employee_id", emp.id).neq("status", "completed").limit(1);
    if (open && open.length > 0) return { ok: false, message: "That person already has a PIP that isn't completed." };

    const { data: row, error } = await db.from("pips").insert({
      title, employee_id: emp.id, manager_id: me.id, start_date: input.startDate, end_date: input.endDate, check_in: input.checkIn,
      // Only sent for custom plans, so the other options keep working before 0035 has been run.
      ...(input.checkIn === "custom" ? { check_in_days: days } : {}),
      reason: input.reason.trim(), status: input.draft ? "draft" : "awaiting_leadership",
    }).select("*").single();
    if (error || !row) return fail(error);
    const pip = row as Pip;
    await db.from("pip_goals").insert(goals.map((text, position) => ({ pip_id: pip.id, position, text })));
    if (dels.length) await db.from("pip_deliverables").insert(dels.map((x, position) => ({ pip_id: pip.id, position, name: x.name, description: x.description, due_date: x.due || null })));
    await db.from("pip_notes").insert({ pip_id: pip.id, author_id: me.id, kind: "activity", body: input.draft ? "Draft saved" : "PIP created and sent to leadership for approval" });
    if (!input.draft) await askLeadership(db, pip, me.full_name);
    revalidatePath("/pip");
    return { ok: true, message: input.draft ? "Draft saved." : `${pipRef(pip.number)} created and sent to leadership for approval. The employee sees it once leadership approves.`, id: pip.id };
  } catch (e) {
    return fail(e);
  }
}

/** Sends a saved draft to leadership for approval. */
export async function sendDraft(id: string): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Sign in again." };
    const db = createAdminClient();
    const { pip, error } = await loadPip(db, id);
    if (error || !pip) return fail(error);
    if (pip.manager_id !== me.id || pip.status !== "draft") return { ok: false, message: "This isn't a draft of yours." };
    await db.from("pips").update({ status: "awaiting_leadership", updated_at: new Date().toISOString() }).eq("id", id);
    await db.from("pip_notes").insert({ pip_id: id, author_id: me.id, kind: "activity", body: "PIP sent to leadership for approval" });
    await askLeadership(db, pip, me.full_name);
    revalidatePath("/pip");
    revalidatePath(`/pip/${id}`);
    return { ok: true, message: "Sent to leadership for approval." };
  } catch (e) {
    return fail(e);
  }
}

/** The manager pulls a plan back from leadership to edit or drop it. */
export async function withdrawPip(id: string): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Sign in again." };
    const db = createAdminClient();
    const { pip, error } = await loadPip(db, id);
    if (error || !pip) return fail(error);
    if (pip.manager_id !== me.id || pip.status !== "awaiting_leadership") return { ok: false, message: "This plan isn't waiting for leadership." };
    await db.from("pips").update({ status: "draft", updated_at: new Date().toISOString() }).eq("id", id).eq("status", "awaiting_leadership");
    await db.from("pip_notes").insert({ pip_id: id, author_id: me.id, kind: "activity", body: "Withdrawn from leadership approval" });
    revalidatePath("/pip");
    revalidatePath("/pip/approvals");
    revalidatePath(`/pip/${id}`);
    return { ok: true, message: "Withdrawn. It is a draft again." };
  } catch (e) {
    return fail(e);
  }
}

/** Leadership approves: only now does the employee see the plan, get the email and can accept. */
export async function approvePip(id: string, note: string): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me || !isLeadership(me)) return { ok: false, message: "Only leadership can approve a PIP." };
    const db = createAdminClient();
    const { pip, goals, dels, error } = await loadPip(db, id);
    if (error || !pip) return fail(error);
    if (pip.status !== "awaiting_leadership") return { ok: false, message: "This plan isn't waiting for approval." };
    const now = new Date().toISOString();
    const { error: upErr } = await db.from("pips").update({
      status: "awaiting_acceptance", leadership_id: me.id, leadership_note: note.trim(), leadership_decided_at: now, updated_at: now,
    }).eq("id", id).eq("status", "awaiting_leadership");
    if (upErr) return fail(upErr);
    await db.from("pip_notes").insert([
      { pip_id: id, author_id: me.id, kind: "activity", body: "Approved by leadership and sent to the employee" },
      ...(note.trim() ? [{ pip_id: id, author_id: me.id, kind: "note" as const, body: note.trim() }] : []),
    ]);
    await announce(db, { ...pip, status: "awaiting_acceptance" }, goals, dels);
    if (pip.manager_id) await notify([pip.manager_id], { category: "system", title: "Leadership approved your PIP", body: "The employee has been notified and can accept it now.", href: `/pip/${id}` });
    revalidatePath("/pip");
    revalidatePath("/pip/approvals");
    revalidatePath(`/pip/${id}`);
    return { ok: true, message: "Approved. The employee has been notified." };
  } catch (e) {
    return fail(e);
  }
}

/** Leadership sends it back to the manager as a draft, with a note. */
export async function sendBackPip(id: string, note: string): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me || !isLeadership(me)) return { ok: false, message: "Only leadership can do this." };
    if (!note.trim()) return { ok: false, message: "Add a note so the manager knows what to change." };
    const db = createAdminClient();
    const { pip, error } = await loadPip(db, id);
    if (error || !pip) return fail(error);
    if (pip.status !== "awaiting_leadership") return { ok: false, message: "This plan isn't waiting for approval." };
    const now = new Date().toISOString();
    await db.from("pips").update({ status: "draft", leadership_id: me.id, leadership_note: note.trim(), leadership_decided_at: now, updated_at: now }).eq("id", id).eq("status", "awaiting_leadership");
    await db.from("pip_notes").insert([
      { pip_id: id, author_id: me.id, kind: "activity", body: "Sent back to the manager by leadership" },
      { pip_id: id, author_id: me.id, kind: "note", body: note.trim() },
    ]);
    if (pip.manager_id) await notify([pip.manager_id], { category: "system", title: "Leadership sent your PIP back", body: "Open the plan to read the note.", href: `/pip/${id}` });
    revalidatePath("/pip");
    revalidatePath("/pip/approvals");
    revalidatePath(`/pip/${id}`);
    return { ok: true, message: "Sent back to the manager." };
  } catch (e) {
    return fail(e);
  }
}

/** The employee accepts. Emails the signed agreement to the employee, manager, HR and leadership. */
export async function acceptPip(id: string): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Sign in again." };
    const db = createAdminClient();
    const { pip, goals, dels, error } = await loadPip(db, id);
    if (error || !pip) return fail(error);
    if (pip.employee_id !== me.id) return { ok: false, message: "Only the person on the PIP can accept it." };
    if (pip.status !== "awaiting_acceptance") return { ok: false, message: "This PIP isn't waiting for acceptance." };
    const now = new Date().toISOString();
    const { error: upErr } = await db.from("pips").update({ status: "on_track", accepted_at: now, updated_at: now }).eq("id", id).eq("status", "awaiting_acceptance");
    if (upErr) return fail(upErr);
    await db.from("pip_notes").insert({ pip_id: id, author_id: me.id, kind: "activity", body: "Accepted by the employee" });
    const accepted: Pip = { ...pip, status: "on_track", accepted_at: now };

    // People who get the confirmation: employee, manager, HR and leadership (one email each, deduped).
    const [{ data: hr }, { data: lead }, { data: involved }] = await Promise.all([
      db.from("profiles").select("id, full_name, email").eq("is_hr", true).eq("active", true),
      db.from("profiles").select("id, full_name, email, designation").eq("role", "executive").eq("active", true),
      db.from("profiles").select("id, full_name, email, designation, employee_code").in("id", [pip.employee_id, pip.manager_id].filter(Boolean) as string[]),
    ]);
    const emp = involved?.find((p) => p.id === pip.employee_id);
    const mgr = involved?.find((p) => p.id === pip.manager_id);
    const people = [...(involved ?? []), ...(hr ?? []), ...(lead ?? [])];
    const addresses = [...new Map(people.map((p) => [(p.email as string).toLowerCase(), p.email as string])).values()];
    const acceptedOn = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).format(new Date(now)) + " IST";
    const leaders = (lead ?? []).map((l) => ({ full_name: l.full_name as string, email: l.email as string, designation: (l.designation as string) ?? undefined }));
    if (emp) {
      const pdf = buildPipAgreement(accepted, { full_name: emp.full_name as string, email: emp.email as string, designation: (emp.designation as string) ?? undefined, employee_code: (emp.employee_code as string) ?? undefined },
        mgr ? { full_name: mgr.full_name as string, email: mgr.email as string, designation: (mgr.designation as string) ?? undefined } : null,
        leaders, goals, dels);
      const m = pipAcceptedEmail(emp.full_name as string, (emp.designation as string) ?? null, mgr ? { full_name: mgr.full_name as string, designation: (mgr.designation as string) ?? undefined } : null, leaders, accepted, goals, dels, acceptedOn);
      const res = await sendEachWithAttachments(
        addresses.map((to) => ({ to, ...m })),
        [{ filename: `PIP-Agreement-${(emp.full_name as string).replace(/[^\w]+/g, "-")}.pdf`, content: pdf }],
      );
      if (res.error) console.error("[pip] acceptance email failed:", res.error);
    }
    await notify([pip.manager_id, ...(hr ?? []).map((p) => p.id as string), ...(lead ?? []).map((p) => p.id as string)], {
      category: "system", title: `${me.full_name} accepted their PIP`, body: `${pipRef(pip.number)} is now active.`, href: `/pip/${id}`,
    }, me.id);
    revalidatePath("/pip");
    revalidatePath(`/pip/${id}`);
    return { ok: true, message: "PIP accepted. A signed copy has been emailed to you, your manager, HR and leadership." };
  } catch (e) {
    return fail(e);
  }
}

export type PipUpdate = {
  id: string; status: PipStatus; note: string;
  goals: { id: string; status: ItemStatus }[]; deliverables: { id: string; status: ItemStatus }[];
};

/** The manager moves the overall status plus each goal and deliverable; the employee moves their own goals and deliverables. Either can add a note. */
export async function updatePip(u: PipUpdate): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Sign in again." };
    const db = createAdminClient();
    const { pip, error } = await loadPip(db, u.id);
    if (error || !pip) return fail(error);
    const isManager = pip.manager_id === me.id;
    const isEmployee = pip.employee_id === me.id;
    if (!isManager && !isEmployee) return { ok: false, message: "Only the manager or the employee can update this PIP." };
    if (pip.status === "draft" || pip.status === "awaiting_leadership" || pip.status === "awaiting_acceptance") return { ok: false, message: "The employee hasn't accepted this PIP yet." };
    // The overall status belongs to the manager; the employee only moves their own goals and deliverables.
    if (isManager && !managerStatuses.includes(u.status)) return { ok: false, message: "Pick a status." };
    for (const x of [...u.goals, ...u.deliverables]) if (!itemStatuses.includes(x.status)) return { ok: false, message: "Bad status." };
    const now = new Date().toISOString();
    // Only if the status hasn't moved since it was checked above.
    const { data: moved } = await db.from("pips").update(isManager ? { status: u.status, updated_at: now } : { updated_at: now }).eq("id", u.id).eq("status", pip.status).select("id");
    if (!moved?.length) return { ok: false, message: "This plan just changed. Refresh and try again." };
    for (const g of u.goals) await db.from("pip_goals").update({ status: g.status }).eq("id", g.id).eq("pip_id", u.id);
    for (const d of u.deliverables) await db.from("pip_deliverables").update({ status: d.status }).eq("id", d.id).eq("pip_id", u.id);
    const notes: { pip_id: string; author_id: string; kind: "note" | "activity"; body: string }[] = [];
    if (isManager && u.status !== pip.status) notes.push({ pip_id: u.id, author_id: me.id, kind: "activity", body: `Status set to ${u.status.replace("_", " ")}` });
    if (u.note.trim()) notes.push({ pip_id: u.id, author_id: me.id, kind: "note", body: u.note.trim() });
    if (notes.length) await db.from("pip_notes").insert(notes);
    if (isManager) {
      await notify([pip.employee_id], { category: "system", title: "Your PIP was updated", body: "Open it to see the update.", href: "/pip" });
    } else {
      await notify([pip.manager_id], { category: "system", title: `${me.full_name} updated their PIP progress`, body: "Open the plan to see it.", href: `/pip/${u.id}` });
    }
    revalidatePath("/pip");
    revalidatePath(`/pip/${u.id}`);
    return { ok: true, message: "Saved." };
  } catch (e) {
    return fail(e);
  }
}

// ---- Concerns ----

export async function raiseConcern(input: { kind: ConcernKind; body: string; need: string }): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Sign in again." };
    if (!concernKinds.includes(input.kind)) return { ok: false, message: "Pick a type." };
    if (!input.body.trim()) return { ok: false, message: "Tell us what is happening." };
    const db = createAdminClient();
    const { data: pip } = await db.from("pips").select("id, manager_id, status").eq("employee_id", me.id).in("status", ["awaiting_acceptance", "accepted", "on_track", "at_risk"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!pip) return { ok: false, message: "You can raise a concern while you have an active PIP." };
    const { error } = await db.from("pip_concerns").insert({
      employee_id: me.id, pip_id: pip.id, manager_id: pip.manager_id, kind: input.kind, body: input.body.trim(), need: input.need.trim(),
    });
    if (error) return fail(error);
    await notify([pip.manager_id], { category: "system", title: `${me.full_name} raised a PIP concern`, body: "Approve it to send it to leadership, or reject it.", href: "/pip?tab=concerns" });
    revalidatePath("/pip");
    return { ok: true, message: "Concern sent to your manager." };
  } catch (e) {
    return fail(e);
  }
}

export async function managerDecision(id: string, approve: boolean, note: string): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Sign in again." };
    if (!approve && !note.trim()) return { ok: false, message: "Add a note when you reject." };
    const db = createAdminClient();
    const { data: c, error } = await db.from("pip_concerns").select("*").eq("id", id).maybeSingle();
    if (error || !c) return fail(error);
    if (c.manager_id !== me.id || c.status !== "pending_manager") return { ok: false, message: "This concern isn't waiting on you." };
    const status = approve ? "pending_leadership" : "rejected_by_manager";
    await db.from("pip_concerns").update({ status, manager_note: note.trim(), manager_decided_at: new Date().toISOString() }).eq("id", id);
    const { data: emp } = await db.from("profiles").select("full_name").eq("id", c.employee_id).maybeSingle();
    const { data: lead } = await db.from("profiles").select("id").eq("role", "executive").eq("active", true);
    const name = (emp?.full_name as string) ?? "An employee";
    await notify((lead ?? []).map((p) => p.id as string), {
      category: "system",
      title: approve ? `${name}'s PIP concern needs your approval` : `${me.full_name} rejected ${name}'s PIP concern`,
      body: approve ? "A manager approved it. Your decision is needed." : "For your information. No action needed.",
      href: "/pip/concerns",
    });
    await notify([c.employee_id], { category: "system", title: approve ? "Your concern went to leadership" : "Your manager rejected your concern", href: "/pip" });
    revalidatePath("/pip");
    revalidatePath("/pip/concerns");
    return { ok: true, message: approve ? "Sent to leadership." : "Rejected. Leadership has been informed." };
  } catch (e) {
    return fail(e);
  }
}

export async function leadershipDecision(id: string, approve: boolean, note: string): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me || !isLeadership(me)) return { ok: false, message: "Only leadership can decide this." };
    const db = createAdminClient();
    const { data: c, error } = await db.from("pip_concerns").select("*").eq("id", id).maybeSingle();
    if (error || !c) return fail(error);
    if (c.status !== "pending_leadership") return { ok: false, message: "This concern isn't waiting for leadership." };
    await db.from("pip_concerns").update({
      status: approve ? "approved" : "rejected_by_leadership", leadership_id: me.id, leadership_note: note.trim(), leadership_decided_at: new Date().toISOString(),
    }).eq("id", id);
    await notify([c.employee_id, c.manager_id], { category: "system", title: approve ? "PIP concern approved" : "PIP concern rejected by leadership", href: "/pip" });
    revalidatePath("/pip");
    revalidatePath("/pip/concerns");
    return { ok: true, message: approve ? "Approved." : "Rejected." };
  } catch (e) {
    return fail(e);
  }
}
