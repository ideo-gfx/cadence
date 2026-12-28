import { Forward } from "@/components/Forward";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, buttonClass, cx } from "@/components/ui";
import {
  canManageChecklists, canViewAllChecklists, checklistNotReady, dueLabel, kindLabel, managesPerson, ownerLabel, progressOf, syncAutoTasks,
  type Checklist, type ChecklistKind, type ChecklistTask, type TaskOwner,
} from "@/lib/checklists";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { addDays, teamToday } from "@/lib/workday";
import { StartForm } from "./Controls";

const TABS = [["all", "All"], ["onboarding", "Onboarding"], ["offboarding", "Offboarding"]] as const;

type Person = { id: string; full_name: string; email: string; designation: string | null; manager_id: string | null; joined_on: string | null; last_working_day: string | null; active: boolean };

export default async function OnboardingBoard({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const me = await getProfile();
  if (!me) redirect("/");
  const all = canViewAllChecklists(me);
  if (!all && me.role !== "manager" && me.backup_for.length === 0) return <Forward to="/my-checklist" />;
  const manage = canManageChecklists(me);
  const { tab: asked } = await searchParams;
  const tab = TABS.some(([k]) => k === asked) ? asked! : "all";
  const today = teamToday();

  const db = createAdminClient();
  const { data: lists, error } = await db.from("checklists").select("*").order("created_at", { ascending: false });
  if (checklistNotReady(error)) {
    return (
      <AppShell title="Onboarding & exit">
        <EmptyState title="Checklists aren't switched on yet">Run supabase/migrations/0042_onboarding_checklists.sql once in the Supabase SQL Editor, then refresh this page.</EmptyState>
      </AppShell>
    );
  }
  const { data: peopleData } = await db.from("profiles").select("id, full_name, email, designation, manager_id, joined_on, last_working_day, active");
  const people = new Map(((peopleData ?? []) as Person[]).map((p) => [p.id, p]));
  const mine = (userId: string) => all || (people.get(userId) && managesPerson(me, people.get(userId)!));
  const visible = ((lists ?? []) as Checklist[]).filter((l) => mine(l.user_id));
  await Promise.all(visible.map((l) => syncAutoTasks(db, l.id)));
  const { data: taskData } = await db.from("checklist_tasks").select("*").in("checklist_id", visible.map((l) => l.id).concat("00000000-0000-0000-0000-000000000000")).order("position");
  const tasks = (taskData ?? []) as ChecklistTask[];
  const rows = visible
    .map((l) => ({ l, p: people.get(l.user_id), t: tasks.filter((x) => x.checklist_id === l.id) }))
    .filter((r) => r.p && (tab === "all" || r.l.kind === tab));
  const open = rows.filter((r) => r.t.some((x) => !x.done_at));
  const finished = rows.filter((r) => r.t.length > 0 && r.t.every((x) => x.done_at));

  const everyOpen = visible.flatMap((l) => tasks.filter((x) => x.checklist_id === l.id && !x.done_at));
  const week = addDays(today, 7);
  const count = (k: ChecklistKind) => visible.filter((l) => l.kind === k && tasks.some((x) => x.checklist_id === l.id && !x.done_at)).length;

  // People with a date set but no checklist yet, so HR can start one by hand.
  const have = new Set(visible.map((l) => `${l.user_id}|${l.kind}`));
  const startable = !manage
    ? []
    : [...people.values()].flatMap((p) => {
        const out: { id: string; name: string; kind: ChecklistKind }[] = [];
        const name = p.full_name || p.email;
        if (p.active && p.joined_on && !have.has(`${p.id}|onboarding`) && p.joined_on >= addDays(today, -90)) out.push({ id: p.id, name, kind: "onboarding" });
        if (p.last_working_day && !have.has(`${p.id}|offboarding`) && p.last_working_day >= addDays(today, -90)) out.push({ id: p.id, name, kind: "offboarding" });
        return out;
      });

  const stat = (label: string, value: number, tone?: string) => (
    <Card className="p-4"><div className="text-sm text-muted">{label}</div><div className={cx("mt-1 text-2xl font-semibold", tone ?? "text-fg")}>{value}</div></Card>
  );

  const owners = (ts: ChecklistTask[]) => {
    const by = new Map<TaskOwner, { n: number; late: number }>();
    for (const t of ts.filter((x) => !x.done_at && x.owner !== "system")) {
      const v = by.get(t.owner) ?? { n: 0, late: 0 };
      v.n++;
      if (t.due_on < today) v.late++;
      by.set(t.owner, v);
    }
    return [...by.entries()];
  };

  const table = (list: typeof rows, empty: string) =>
    list.length === 0 ? (
      <div className="px-5 py-8 text-center text-sm text-muted">{empty}</div>
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr className="border-b border-line-subtle text-xs text-muted">
            <th className="px-5 py-2.5 font-medium">Person</th><th className="px-3 py-2.5 font-medium">Type</th><th className="px-3 py-2.5 font-medium">Date</th>
            <th className="w-52 px-3 py-2.5 font-medium">Progress</th><th className="px-3 py-2.5 font-medium">Waiting on</th><th className="px-5 py-2.5" />
          </tr></thead>
          <tbody>
            {list.map(({ l, p, t }) => {
              const pr = progressOf(t);
              return (
                <tr key={l.id} className="border-b border-line-subtle last:border-b-0 hover:bg-hover">
                  <td className="px-5 py-3"><div className="font-medium text-fg">{p!.full_name || p!.email}</div><div className="text-xs text-muted">{p!.designation || "No designation"}</div></td>
                  <td className="px-3 py-3"><Badge tone={l.kind === "onboarding" ? "success" : "warning"}>{kindLabel[l.kind]}</Badge></td>
                  <td className="whitespace-nowrap px-3 py-3 text-fg-secondary">{l.kind === "onboarding" ? (l.anchor_date > today ? "Joins " : "Joined ") : "Last day "}{dueLabel(l.anchor_date)}</td>
                  <td className="px-3 py-3">
                    <div className="h-1.5 overflow-hidden rounded-full bg-inset"><div className="h-full rounded-full bg-primary" style={{ width: `${pr.pct}%` }} /></div>
                    <div className="mt-1 text-xs text-muted">{pr.done} of {pr.total} done</div>
                  </td>
                  <td className="px-3 py-3"><div className="flex flex-wrap gap-1">{owners(t).length === 0 ? <span className="text-muted">Nothing open</span> : owners(t).map(([o, v]) => <Badge key={o} tone={v.late ? "danger" : "neutral"}>{ownerLabel[o]} · {v.n}{v.late ? `, ${v.late} overdue` : ""}</Badge>)}</div></td>
                  <td className="px-5 py-3 text-right"><Link href={`/onboarding/${l.id}`} className={buttonClass({ variant: "secondary", size: "sm" })}>Open</Link></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );

  return (
    <AppShell
      title="Onboarding & exit"
      description={manage ? "Everyone who is joining or leaving, and what is still open." : "Joiners and leavers in your team, and what is still open."}
      actions={manage ? <Link href="/onboarding/templates" className={buttonClass({ variant: "secondary" })}>Templates</Link> : undefined}
    >
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stat("Joining, in progress", count("onboarding"))}
        {stat("Leaving, in progress", count("offboarding"))}
        {stat("Tasks due this week", everyOpen.filter((t) => t.due_on >= today && t.due_on <= week && t.owner !== "system").length, "text-warning")}
        {stat("Overdue", everyOpen.filter((t) => t.due_on < today && t.owner !== "system").length, "text-danger")}
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex overflow-hidden rounded-lg border border-line">
          {TABS.map(([k, label]) => (
            <Link key={k} href={k === "all" ? "/onboarding" : `/onboarding?tab=${k}`} className={cx("px-4 py-1.5 text-sm", tab === k ? "bg-primary text-on-brand" : "text-fg-secondary hover:bg-hover")}>{label}</Link>
          ))}
        </div>
        {manage && <StartForm people={startable} />}
      </div>
      <Card className="overflow-hidden">{table(open, "Nobody is joining or leaving right now. A checklist starts when you add a person with a joining date, or set a last working day.")}</Card>
      {finished.length > 0 && (
        <>
          <h2 className="mb-3 mt-8 text-lg font-semibold">Finished</h2>
          <Card className="overflow-hidden">{table(finished, "")}</Card>
        </>
      )}
    </AppShell>
  );
}
