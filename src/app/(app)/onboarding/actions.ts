"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import {
  OWNERS, canManageChecklists, canTick, startChecklist, syncAutoTasks,
  type ChecklistKind, type TaskOwner,
} from "@/lib/checklists";


export type ActionState = { ok: boolean; message: string } | null;

async function requireManage() {
  const me = await getProfile();
  if (!me || !canManageChecklists(me)) throw new Error("Only HR or an admin can do this.");
  return me;
}

const refresh = () => {
  revalidatePath("/onboarding");
  revalidatePath("/my-checklist");
};

/** Ticks or unticks one task, if the person is allowed to. */
export async function toggleTask(taskId: string, done: boolean): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) throw new Error("Sign in again.");
    const db = createAdminClient();
    const { data: t } = await db.from("checklist_tasks").select("id, owner, auto_key, checklist_id").eq("id", taskId).maybeSingle();
    if (!t) return { ok: false, message: "That task no longer exists." };
    const { data: c } = await db.from("checklists").select("id, user_id").eq("id", t.checklist_id).single();
    const { data: subject } = await db.from("profiles").select("id, manager_id").eq("id", c!.user_id).single();
    if (!subject || !canTick(me, t as { owner: TaskOwner; auto_key: string | null }, subject)) {
      return { ok: false, message: "This task is not yours to tick." };
    }
    const { error } = await db
      .from("checklist_tasks")
      .update(done ? { done_at: new Date().toISOString(), done_by: me.id, done_auto: false } : { done_at: null, done_by: null, done_auto: false })
      .eq("id", taskId);
    if (error) return { ok: false, message: error.message };
    refresh();
    revalidatePath(`/onboarding/${c!.id}`);
    return { ok: true, message: "Saved." };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** HR adds a one-off task to a single person's checklist. */
export async function addTask(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireManage();
    const checklistId = String(form.get("checklist_id") ?? "");
    const title = String(form.get("title") ?? "").trim();
    const owner = String(form.get("owner") ?? "hr") as TaskOwner;
    const due = String(form.get("due_on") ?? "");
    if (!title) return { ok: false, message: "Enter the task." };
    if (!OWNERS.includes(owner)) return { ok: false, message: "Choose who owns it." };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return { ok: false, message: "Choose a due date." };
    const db = createAdminClient();
    const { data: last } = await db.from("checklist_tasks").select("position, phase").eq("checklist_id", checklistId).order("position", { ascending: false }).limit(1);
    const { error } = await db.from("checklist_tasks").insert({
      checklist_id: checklistId, title, owner, due_on: due, phase: "Extra", position: (last?.[0]?.position ?? 0) + 1,
    });
    if (error) return { ok: false, message: error.message };
    revalidatePath(`/onboarding/${checklistId}`);
    refresh();
    return { ok: true, message: "Task added." };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** Starts a checklist by hand, for someone whose date was set before checklists existed. */
export async function startFor(userId: string, kind: ChecklistKind): Promise<ActionState & { id?: string }> {
  try {
    const me = await requireManage();
    const db = createAdminClient();
    const { data: p } = await db
      .from("profiles")
      .select("id, full_name, email, manager_id, active, joined_on, last_working_day")
      .eq("id", userId)
      .single();
    if (!p) return { ok: false, message: "Person not found." };
    const date = kind === "onboarding" ? p.joined_on : p.last_working_day;
    if (!date) {
      return { ok: false, message: kind === "onboarding" ? "Set their joining date in People first." : "Set their last working day in People first." };
    }
    const id = await startChecklist(db, p, kind, me.id);
    refresh();
    return { ok: true, message: "Started.", id: id ?? undefined };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function refreshChecklist(checklistId: string) {
  await syncAutoTasks(createAdminClient(), checklistId);
  revalidatePath(`/onboarding/${checklistId}`);
}

/** Template editor: save one step (new when there is no id). */
export async function saveTemplateTask(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireManage();
    const id = String(form.get("id") ?? "");
    const kind = String(form.get("kind") ?? "") as ChecklistKind;
    const title = String(form.get("title") ?? "").trim();
    const phase = String(form.get("phase") ?? "").trim();
    const owner = String(form.get("owner") ?? "") as TaskOwner;
    const offset = Number(form.get("due_offset"));
    if (kind !== "onboarding" && kind !== "offboarding") return { ok: false, message: "Unknown checklist." };
    if (!title) return { ok: false, message: "Enter the task." };
    if (!phase) return { ok: false, message: "Enter the phase, for example Day 1." };
    if (!OWNERS.includes(owner)) return { ok: false, message: "Choose who owns it." };
    if (!Number.isInteger(offset) || Math.abs(offset) > 365) return { ok: false, message: "Due days must be a whole number." };
    const db = createAdminClient();
    const row = { kind, title, phase, owner, due_offset: offset, detail: String(form.get("detail") ?? "").trim() };
    if (id) {
      const { error } = await db.from("checklist_template_tasks").update(row).eq("id", id);
      if (error) return { ok: false, message: error.message };
    } else {
      const { data: last } = await db.from("checklist_template_tasks").select("position").eq("kind", kind).order("position", { ascending: false }).limit(1);
      const { error } = await db.from("checklist_template_tasks").insert({ ...row, position: (last?.[0]?.position ?? 0) + 1 });
      if (error) return { ok: false, message: error.message };
    }
    revalidatePath("/onboarding/templates");
    return { ok: true, message: "Saved. New checklists will use it; existing ones stay as they are." };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function deleteTemplateTask(id: string): Promise<ActionState> {
  try {
    await requireManage();
    const { error } = await createAdminClient().from("checklist_template_tasks").delete().eq("id", id);
    if (error) return { ok: false, message: error.message };
    revalidatePath("/onboarding/templates");
    return { ok: true, message: "Removed." };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

