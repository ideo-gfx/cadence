import { formatDay } from "./workday";

// Onboarding and offboarding checklists (IP-14, migration 0042).
export type ChecklistKind = "onboarding" | "offboarding";
export type TaskOwner = "hr" | "admin" | "manager" | "employee" | "system";

export type ChecklistTask = {
  id: string;
  checklist_id: string;
  title: string;
  detail: string;
  phase: string;
  owner: TaskOwner;
  due_on: string;
  auto_key: string | null;
  position: number;
  done_at: string | null;
  done_by: string | null;
  done_auto: boolean;
};
export type Checklist = { id: string; user_id: string; kind: ChecklistKind; anchor_date: string; created_at: string };
export type TemplateTask = {
  id: string;
  kind: ChecklistKind;
  title: string;
  detail: string;
  phase: string;
  owner: TaskOwner;
  due_offset: number;
  auto_key: string | null;
  position: number;
};

export const ownerLabel: Record<TaskOwner, string> = { hr: "HR", admin: "Admin", manager: "Manager", employee: "Employee", system: "System" };
export const OWNERS: TaskOwner[] = ["hr", "admin", "manager", "employee"];
export const kindLabel: Record<ChecklistKind, string> = { onboarding: "Joining", offboarding: "Leaving" };
export const AUTO_KEYS: Record<string, string> = {
  account_created: "Added in People",
  offer_letter: "Documents vault",
  id_docs: "Documents vault",
  bgv_started: "BGV status",
  welcome_email: "Welcome email",
  cpin: "Cadence PIN",
  resignation: "Last working day",
  access_off: "Account switched off",
};


type Viewer = { id: string; is_admin: boolean; is_hr: boolean; role: string; backup_for?: string[] };
export const canManageChecklists = (p: Viewer) => p.is_admin || p.is_hr;
export const canViewAllChecklists = (p: Viewer) => p.is_admin || p.is_hr || p.role === "executive";
export const managesPerson = (p: Viewer, subject: { manager_id: string | null }) =>
  !!subject.manager_id && (subject.manager_id === p.id || (p.backup_for ?? []).includes(subject.manager_id));

/** Can this viewer tick this task for this person? */
export function canTick(p: Viewer, task: Pick<ChecklistTask, "owner" | "auto_key">, subject: { id: string; manager_id: string | null }) {
  if (task.owner === "system" || task.auto_key) return false;
  if (canManageChecklists(p)) return true;
  if (task.owner === "manager") return managesPerson(p, subject);
  if (task.owner === "employee") return p.id === subject.id;
  return false;
}

export const progressOf = (tasks: Pick<ChecklistTask, "done_at">[]) => {
  const done = tasks.filter((t) => t.done_at).length;
  return { done, total: tasks.length, pct: tasks.length ? Math.round((done / tasks.length) * 100) : 0 };
};

export const dueLabel = (d: string) => formatDay(d, { day: "numeric", month: "short" });

/** Groups tasks by phase, keeping the order they first appear in. */
export function byPhase<T extends { phase: string }>(tasks: T[]): [string, T[]][] {
  const out: [string, T[]][] = [];
  for (const t of tasks) {
    const g = out.find(([p]) => p === t.phase);
    if (g) g[1].push(t);
    else out.push([t.phase, [t]]);
  }
  return out;
}

