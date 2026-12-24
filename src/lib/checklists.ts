import type { SupabaseClient } from "@supabase/supabase-js";
import { notify } from "./notify";
import { addDays } from "./workday";

import type { ChecklistKind, TaskOwner, ChecklistTask, TemplateTask } from "./checklist-meta";
import { dueLabel, ownerLabel } from "./checklist-meta";
export * from "./checklist-meta";

export const checklistNotReady = (e: { message?: string } | null | undefined) =>
  !!e && /checklists|checklist_tasks|checklist_template_tasks|schema cache|does not exist/i.test(e.message ?? "");

type Subject = { id: string; full_name: string; email: string; manager_id: string | null; active: boolean; joined_on: string | null; last_working_day: string | null };

async function recipientsFor(db: SupabaseClient, owner: TaskOwner, subject: Pick<Subject, "id" | "manager_id">): Promise<string[]> {
  if (owner === "employee") return [subject.id];
  if (owner === "manager") return subject.manager_id ? [subject.manager_id] : await peopleWith(db, "is_hr");
  if (owner === "admin") return peopleWith(db, "is_admin");
  const hr = await peopleWith(db, "is_hr");
  return hr.length ? hr : peopleWith(db, "is_admin");
}
async function peopleWith(db: SupabaseClient, flag: "is_hr" | "is_admin") {
  const { data } = await db.from("profiles").select("id").eq("active", true).eq(flag, true);
  return (data ?? []).map((r) => r.id as string);
}

/** Copies the template into a new checklist for this person. Does nothing if one exists. */
export async function startChecklist(db: SupabaseClient, subject: Subject, kind: ChecklistKind, createdBy: string | null): Promise<string | null> {
  const anchor = kind === "onboarding" ? subject.joined_on : subject.last_working_day;
  if (!anchor) return null;
  const { data: existing, error: e0 } = await db.from("checklists").select("id").eq("user_id", subject.id).eq("kind", kind).maybeSingle();
  if (e0) {
    if (checklistNotReady(e0)) return null;
    throw new Error(e0.message);
  }
  if (existing) return existing.id as string;
  const { data: tpl } = await db.from("checklist_template_tasks").select("*").eq("kind", kind).order("position");
  const rows = (tpl ?? []) as TemplateTask[];
  if (rows.length === 0) return null;
  const { data: created, error } = await db
    .from("checklists")
    .insert({ user_id: subject.id, kind, anchor_date: anchor, created_by: createdBy })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") return null; // another request got there first
    throw new Error(error.message);
  }
  await db.from("checklist_tasks").insert(
    rows.map((t, i) => ({
      checklist_id: created.id,
      title: t.title,
      detail: t.detail,
      phase: t.phase,
      owner: t.owner,
      due_on: addDays(anchor, t.due_offset),
      auto_key: t.auto_key,
      position: i + 1,
    })),
  );
  await syncAutoTasks(db, created.id as string);
  const name = subject.full_name || subject.email;
  await notify(await peopleWith(db, "is_hr"), {
    category: "system",
    title: kind === "onboarding" ? `Onboarding checklist started for ${name}` : `Offboarding checklist started for ${name}`,
    body: kind === "onboarding" ? `Joins ${dueLabel(anchor)}.` : `Last working day ${dueLabel(anchor)}.`,
    href: `/onboarding/${created.id}`,
  }, createdBy ?? undefined);
  return created.id as string;
}

/** Starts whatever checklists this person needs right now (joining soon or recently, or leaving). */
export async function ensureChecklists(db: SupabaseClient, userId: string, createdBy: string | null, today: string) {
  const { data: p } = await db
    .from("profiles")
    .select("id, full_name, email, manager_id, active, joined_on, last_working_day")
    .eq("id", userId)
    .maybeSingle();
  if (!p) return;
  const s = p as Subject;
  if (s.active && s.joined_on && s.joined_on >= addDays(today, -30)) await startChecklist(db, s, "onboarding", createdBy);
  if (s.last_working_day && s.last_working_day >= addDays(today, -30)) await startChecklist(db, s, "offboarding", createdBy);
}

/** Ticks tasks that Cadence can tell are done from its own data. */
export async function syncAutoTasks(db: SupabaseClient, checklistId: string) {
  const { data: open } = await db.from("checklist_tasks").select("id, auto_key").eq("checklist_id", checklistId).is("done_at", null).not("auto_key", "is", null);
  if (!open || open.length === 0) return;
  const { data: c } = await db.from("checklists").select("user_id").eq("id", checklistId).single();
  if (!c) return;
  const uid = c.user_id as string;
  const has = async (table: string, extra?: (q: any) => any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    let q = db.from(table).select("*", { count: "exact", head: true }).eq("user_id", uid);
    if (extra) q = extra(q);
    const { count, error } = await q;
    return !error && (count ?? 0) > 0;
  };
  const keys = new Set(open.map((t) => t.auto_key as string));
  const ok: Record<string, boolean> = { account_created: true, resignation: true };
  // A file from the joining form counts only once HR has verified it.
  const verified = (slot: string) => has("joining_items", (q) => q.eq("slot", slot).eq("status", "verified"));
  if (keys.has("offer_letter")) ok.offer_letter = (await has("vault_documents", (q) => q.eq("doc_type", "offer_letter"))) || (await verified("ideo_letter"));
  if (keys.has("id_docs")) ok.id_docs = (await has("vault_documents", (q) => q.eq("doc_type", "id_proof"))) || (await verified("aadhaar"));
  if (keys.has("bgv_started")) ok.bgv_started = await has("bgv_status", (q) => q.neq("status", "not_started"));
  if (keys.has("welcome_email")) ok.welcome_email = await has("welcome_emails");
  if (keys.has("cpin")) ok.cpin = await has("cpins");
  if (keys.has("access_off")) {
    const { data: p } = await db.from("profiles").select("active").eq("id", uid).single();
    ok.access_off = p ? !p.active : false;
  }
  const ids = open.filter((t) => ok[t.auto_key as string]).map((t) => t.id as string);
  if (ids.length) await db.from("checklist_tasks").update({ done_at: new Date().toISOString(), done_auto: true }).in("id", ids);
}

/** Daily: start missing checklists, tick auto tasks, remind owners on the due date, escalate after 2 days. */
export async function runChecklistJob(db: SupabaseClient, today: string): Promise<{ detail: string }> {
  const { data: people, error } = await db
    .from("profiles")
    .select("id, full_name, email, manager_id, active, joined_on, last_working_day");
  if (error) throw new Error(error.message);
  let started = 0;
  for (const p of (people ?? []) as Subject[]) {
    if (p.active && p.joined_on && p.joined_on >= addDays(today, -30) && p.joined_on <= addDays(today, 14)) {
      if (await startChecklist(db, p, "onboarding", null)) started++;
    }
    if (p.last_working_day && p.last_working_day >= addDays(today, -30)) {
      if (await startChecklist(db, p, "offboarding", null)) started++;
    }
  }
  const { data: lists, error: le } = await db.from("checklists").select("id, user_id, kind");
  if (le) {
    if (checklistNotReady(le)) return { detail: "Run migration 0042 first." };
    throw new Error(le.message);
  }
  const subject = new Map(((people ?? []) as Subject[]).map((p) => [p.id, p]));
  let reminded = 0;
  let escalated = 0;
  for (const l of lists ?? []) {
    await syncAutoTasks(db, l.id as string);
    const s = subject.get(l.user_id as string);
    if (!s) continue;
    const name = s.full_name || s.email;
    const { data: tasks } = await db.from("checklist_tasks").select("*").eq("checklist_id", l.id).is("done_at", null).lte("due_on", today);
    for (const t of (tasks ?? []) as (ChecklistTask & { reminded_on: string | null; escalated_on: string | null })[]) {
      if (t.owner === "system") continue;
      if (!t.reminded_on) {
        await notify(await recipientsFor(db, t.owner, s), {
          category: "system",
          title: t.owner === "employee" ? `Your task: ${t.title}` : `${t.title}: ${name}`,
          body: `${l.kind === "onboarding" ? "Onboarding" : "Offboarding"} checklist, due ${dueLabel(t.due_on)}.`,
          href: t.owner === "employee" ? "/my-checklist" : `/onboarding/${l.id}`,
        });
        await db.from("checklist_tasks").update({ reminded_on: today }).eq("id", t.id);
        reminded++;
      }
      if (!t.escalated_on && t.due_on <= addDays(today, -2)) {
        const to = t.owner === "manager" ? await peopleWith(db, "is_hr") : [s.manager_id];
        await notify(to, {
          category: "system",
          title: `Overdue: ${t.title}`,
          body: `${name}'s ${l.kind} checklist, ${ownerLabel[t.owner]} task, was due ${dueLabel(t.due_on)}.`,
          href: `/onboarding/${l.id}`,
        });
        await db.from("checklist_tasks").update({ escalated_on: today }).eq("id", t.id);
        escalated++;
      }
    }
  }
  return { detail: `Started ${started}, reminded ${reminded}, escalated ${escalated}.` };
}
