import { Forward } from "@/components/Forward";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, Eyebrow, buttonClass } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { STAGES, dayLabel, hasGoals, overallProgress, perfNotReady, ratingLabel, ratingTone, stageLabel, type Cycle, type Goal, type Review } from "@/lib/performance";
import { GoalsCard } from "./GoalsCard";
import { ResultCard } from "./ResultCard";
import { SelfForm } from "./Forms";

export default async function Performance() {
  const me = await getProfile();
  if (!me) redirect("/");
  if (!hasGoals(me)) return <Forward to="/performance/cycles" />;
  const db = createAdminClient();
  const { data: mineRows, error } = await db.from("perf_reviews").select("*").eq("employee_id", me.id).order("created_at", { ascending: false }).limit(1);
  if (error && perfNotReady(error)) {
    return <AppShell title="Performance"><EmptyState title="Performance isn't switched on yet">Run supabase/migrations/0040_performance.sql once in the Supabase SQL Editor, then refresh this page.</EmptyState></AppShell>;
  }
  const review = ((mineRows ?? [])[0] ?? null) as Review | null;
  let cycle: Cycle | null = null;
  let goals: Goal[] = [];
  if (review) {
    const [{ data: c }, { data: g }] = await Promise.all([
      db.from("perf_cycles").select("*").eq("id", review.cycle_id).maybeSingle(),
      db.from("perf_goals").select("*").eq("review_id", review.id).order("position"),
    ]);
    cycle = c as Cycle | null;
    goals = (g ?? []) as Goal[];
  }

  // A manager also sees their team's reviews of the latest cycle.
  const { data: teamRows } = me.role === "manager" || me.backup_for.length
    ? await db.from("perf_reviews").select("*").in("manager_id", [me.id, ...me.backup_for]).order("created_at", { ascending: false })
    : { data: [] };
  const team = ((teamRows ?? []) as Review[]).filter((r) => r.employee_id !== me.id);
  const cycleIds = [...new Set(team.map((r) => r.cycle_id))];
  const [{ data: cs }, { data: ps }, { data: tg }] = await Promise.all([
    cycleIds.length ? db.from("perf_cycles").select("*").in("id", cycleIds) : Promise.resolve({ data: [] }),
    team.length ? db.from("profiles").select("id, full_name").in("id", team.map((r) => r.employee_id)) : Promise.resolve({ data: [] }),
    team.length ? db.from("perf_goals").select("*").in("review_id", team.map((r) => r.id)) : Promise.resolve({ data: [] }),
  ]);
  const cyc = (id: string) => ((cs ?? []) as Cycle[]).find((c) => c.id === id);
  const nm = (id: string) => ((ps ?? []) as { id: string; full_name: string }[]).find((p) => p.id === id)?.full_name ?? "Employee";
  const gOf = (id: string) => ((tg ?? []) as Goal[]).filter((g) => g.review_id === id);

  return (
    <AppShell title="Performance" description="Your goals and appraisals.">
      <div className="grid gap-4">
        {!review || !cycle ? (
          <EmptyState title="No appraisal cycle yet">When HR opens a cycle you will set your goals here.</EmptyState>
        ) : (
          <>
            <Card className="p-5">
              <Eyebrow>{cycle.name} · {dayLabel(cycle.start_date)} to {dayLabel(cycle.end_date)}</Eyebrow>
              <div className="mt-3 flex flex-wrap gap-2">
                {STAGES.map((s) => (
                  <span key={s} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${s === cycle.stage ? "bg-primary text-on-brand" : STAGES.indexOf(s) < STAGES.indexOf(cycle.stage) ? "bg-success/12 text-success" : "bg-subtle text-muted"}`}>{stageLabel[s]}</span>
                ))}
              </div>
              <p className="mt-3 text-sm text-fg-secondary">Overall progress <b className="text-fg">{overallProgress(goals)}%</b>{review.goals_only ? " · Interns are on goals only." : ""}</p>
            </Card>
            <GoalsCard reviewId={review.id} goals={goals} mine manager={false} approved={!!review.goals_approved_at} stage={cycle.stage} />
            {!review.goals_only && cycle.stage === "self" && (
              <Card className="p-5"><Eyebrow>Your self review</Eyebrow><div className="mt-3"><SelfForm id={review.id} rating={review.self_rating} comment={review.self_comment} /></div></Card>
            )}
            {!review.goals_only && cycle.stage !== "self" && review.self_done_at && (
              <Card className="p-5"><Eyebrow>Your self review</Eyebrow><p className="mt-2 text-sm text-fg">{review.self_rating}/5 · {ratingLabel[review.self_rating ?? 3]}</p><p className="mt-1 text-sm text-fg-secondary">{review.self_comment}</p></Card>
            )}
            {cycle.stage === "shared" && review.approved_at && <ResultCard review={review} />}
            {cycle.stage !== "shared" && !review.goals_only && <p className="text-xs text-muted">Your rating and feedback appear here once leadership approves and the cycle is shared.</p>}
          </>
        )}
        {team.length > 0 && (
          <Card className="p-5">
            <Eyebrow>Your team ({team.length})</Eyebrow>
            {team.map((r) => {
              const c = cyc(r.cycle_id);
              return (
                <Link key={r.id} href={`/performance/${r.id}`} className="mt-2 flex items-center justify-between gap-3 border-t border-line-subtle pt-3 hover:bg-hover">
                  <div><p className="text-sm font-medium text-fg">{nm(r.employee_id)}</p><p className="text-xs text-muted">{c?.name} · {stageLabel[c?.stage ?? "goals"]} · progress {overallProgress(gOf(r.id))}%</p></div>
                  <div className="flex items-center gap-2">
                    {!r.goals_approved_at && <Badge tone="warning">Goals to approve</Badge>}
                    {r.overall && <Badge tone={ratingTone(r.overall)}>{r.overall}/5</Badge>}
                    <span className={buttonClass({ size: "sm", variant: "secondary" })}>Open</span>
                  </div>
                </Link>
              );
            })}
          </Card>
        )}
      </div>
    </AppShell>
  );
}
