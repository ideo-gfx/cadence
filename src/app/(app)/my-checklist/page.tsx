import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Card, EmptyState } from "@/components/ui";
import { byPhase, progressOf, syncAutoTasks, type Checklist, type ChecklistTask } from "@/lib/checklists";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { teamToday } from "@/lib/workday";
import { TaskRow } from "../onboarding/Controls";

export default async function MyChecklist() {
  const me = await getProfile();
  if (!me) redirect("/");
  const db = createAdminClient();
  const { data: lists } = await db.from("checklists").select("*").eq("user_id", me.id).order("created_at", { ascending: false });
  const ls = (lists ?? []) as Checklist[];
  if (ls.length === 0) {
    return (
      <AppShell title="My checklist">
        <EmptyState title="Nothing here right now">When you join or leave, your checklist shows up here.</EmptyState>
      </AppShell>
    );
  }
  const today = teamToday();
  const first = (me.full_name || me.email).split(" ")[0];
  return (
    <AppShell title="My checklist" description="What you need to finish, and what others are handling for you.">
      {await Promise.all(
        ls.map(async (l) => {
          await syncAutoTasks(db, l.id);
          const { data } = await db.from("checklist_tasks").select("*").eq("checklist_id", l.id).order("position");
          const tasks = (data ?? []) as ChecklistTask[];
          const mine = tasks.filter((t) => t.owner === "employee");
          const others = tasks.filter((t) => t.owner !== "employee");
          const pm = progressOf(mine);
          return (
            <div key={l.id}>
              <Card className="mb-4 bg-[image:var(--brand-tint)] p-6">
                <h2 className="text-xl font-semibold">{l.kind === "onboarding" ? `Welcome to IDEO Graphics, ${first}` : "Your last days at IDEO Graphics"}</h2>
                <p className="mt-1 text-fg-secondary">{l.kind === "onboarding" ? "A few things for you to finish in your first days. HR and your manager do the rest." : "A few things for you to finish before your last day. HR and your manager handle the rest."}</p>
                <div className="mt-4 flex items-center gap-3">
                  <div className="h-2 max-w-sm flex-1 overflow-hidden rounded-full bg-inset"><div className="h-full rounded-full bg-primary" style={{ width: `${pm.pct}%` }} /></div>
                  <b className="text-sm">{pm.done} of {pm.total} yours done</b>
                </div>
              </Card>
              {mine.length > 0 && (
                <Card className="mb-4 p-5">
                  <h2 className="text-md font-semibold">Your tasks</h2>
                  <p className="mb-1 text-sm text-muted">Only you can tick these.</p>
                  {mine.map((t) => <TaskRow key={t.id} task={t} today={today} mayTick showOwner={false} />)}
                </Card>
              )}
              {others.length > 0 && (
                <Card className="mb-6 p-5">
                  <h2 className="text-md font-semibold">Being handled for you</h2>
                  <p className="mb-1 text-sm text-muted">No action needed.</p>
                  {byPhase(others).flatMap(([, ts]) => ts).map((t) => <TaskRow key={t.id} task={t} today={today} mayTick={false} />)}
                </Card>
              )}
            </div>
          );
        }),
      )}
    </AppShell>
  );
}
