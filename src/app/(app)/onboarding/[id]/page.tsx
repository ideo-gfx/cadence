import { Forward } from "@/components/Forward";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, buttonClass, cx } from "@/components/ui";
import {
  byPhase, canManageChecklists, canTick, canViewAllChecklists, kindLabel, managesPerson, ownerLabel, progressOf, syncAutoTasks, dueLabel,
  type Checklist, type ChecklistTask, type TaskOwner,
} from "@/lib/checklists";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { addDays, formatDay, teamToday } from "@/lib/workday";
import { AddTaskForm, TaskRow } from "../Controls";

export default async function ChecklistPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ by?: string }> }) {
  const me = await getProfile();
  if (!me) redirect("/");
  const { id } = await params;
  const { by } = await searchParams;
  const db = createAdminClient();
  const { data: c } = await db.from("checklists").select("*").eq("id", id).maybeSingle();
  if (!c) notFound();
  const list = c as Checklist;
  const { data: p } = await db.from("profiles").select("id, full_name, email, designation, manager_id, joined_on, last_working_day").eq("id", list.user_id).single();
  if (!p) notFound();
  const allowed = canViewAllChecklists(me) || managesPerson(me, p) || p.id === me.id;
  if (!allowed) return <Forward to="/onboarding" />;
  if (p.id === me.id && !canViewAllChecklists(me)) return <Forward to="/my-checklist" />;
  await syncAutoTasks(db, id);
  const { data: t } = await db.from("checklist_tasks").select("*").eq("checklist_id", id).order("position");
  const tasks = (t ?? []) as ChecklistTask[];
  const today = teamToday();
  const pr = progressOf(tasks);
  const overdue = tasks.filter((x) => !x.done_at && x.due_on < today && x.owner !== "system").length;
  const manage = canManageChecklists(me);
  const owner = by === "owner";
  const name = p.full_name || p.email;
  const groups: [string, ChecklistTask[]][] = owner
    ? (["hr", "admin", "manager", "employee", "system"] as TaskOwner[]).map((o) => [`Waiting on ${ownerLabel[o]}`, tasks.filter((x) => x.owner === o)] as [string, ChecklistTask[]]).filter(([, v]) => v.length > 0)
    : byPhase(tasks);
  const daysLeft = list.kind === "offboarding" ? Math.max(0, Math.round((Date.parse(list.anchor_date) - Date.parse(today)) / 86400000)) : null;
  const sub = list.kind === "onboarding"
    ? `Onboarding · ${p.designation || "No designation"} · ${list.anchor_date > today ? "Joins" : "Joined"} ${formatDay(list.anchor_date, { day: "numeric", month: "short", year: "numeric" })}`
    : `Offboarding · ${p.designation || "No designation"} · Last working day ${formatDay(list.anchor_date, { day: "numeric", month: "short", year: "numeric" })}`;

  return (
    <AppShell
      title={name}
      description={sub}
      actions={<Link href="/onboarding" className={buttonClass({ variant: "secondary" })}>← All checklists</Link>}
    >
      <Card className="mb-4 flex flex-wrap items-center gap-4 p-4">
        <b className="text-md">{pr.done} of {pr.total} done</b>
        <div className="h-2 min-w-40 flex-1 overflow-hidden rounded-full bg-inset"><div className="h-full rounded-full bg-primary" style={{ width: `${pr.pct}%` }} /></div>
        {overdue > 0 ? <Badge tone="danger">{overdue} overdue</Badge> : pr.done === pr.total ? <Badge tone="success">All done</Badge> : <Badge tone="success">On track</Badge>}
        {daysLeft !== null && <Badge tone="warning">{daysLeft} day{daysLeft === 1 ? "" : "s"} left</Badge>}
        <div className="inline-flex overflow-hidden rounded-lg border border-line text-sm">
          <Link href={`/onboarding/${id}`} className={cx("px-3 py-1", !owner ? "bg-primary text-on-brand" : "text-fg-secondary hover:bg-hover")}>By phase</Link>
          <Link href={`/onboarding/${id}?by=owner`} className={cx("px-3 py-1", owner ? "bg-primary text-on-brand" : "text-fg-secondary hover:bg-hover")}>By owner</Link>
        </div>
      </Card>
      {groups.map(([label, ts]) => (
        <Card key={label} className="mb-4 p-5">
          <div className="mb-1 flex items-center justify-between">
            <h2 className="text-md font-semibold">{label}</h2>
            <span className="text-xs text-muted">{ts.filter((x) => x.done_at).length} of {ts.length} done</span>
          </div>
          {ts.map((x) => <TaskRow key={x.id} task={x} today={today} showOwner={!owner} mayTick={canTick(me, x, p)} />)}
        </Card>
      ))}
      {manage && (
        <Card className="p-5">
          <h2 className="text-md font-semibold">Add a task</h2>
          <p className="text-sm text-muted">Only for this person. To change it for everyone, edit the template.</p>
          <AddTaskForm checklistId={id} defaultDue={addDays(today, 3)} />
        </Card>
      )}
      <p className="mt-4 text-xs text-muted">Started {dueLabel(list.created_at.slice(0, 10))}. {kindLabel[list.kind]} checklist. Owners are reminded on the due date, and the reporting manager is told when a task is 2 days late.</p>
    </AppShell>
  );
}
