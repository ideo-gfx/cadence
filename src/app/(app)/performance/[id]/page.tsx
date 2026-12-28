import { Forward } from "@/components/Forward";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, Eyebrow, buttonClass } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { isExec, managerCanSubmit, overallProgress, perfNotReady, ratingLabel, stageLabel, suggestionLabel, type Cycle, type Goal, type Review } from "@/lib/performance";
import { GoalsCard } from "../GoalsCard";
import { ResultCard } from "../ResultCard";
import { ApproveGoals, LeadershipForm, ManagerForm } from "../Forms";

export default async function ReviewDetail({ params }: { params: Promise<{ id: string }> }) {
  const me = await getProfile();
  if (!me) redirect("/");
  const { id } = await params;
  const db = createAdminClient();
  const { data: r, error } = await db.from("perf_reviews").select("*").eq("id", id).maybeSingle();
  if (error && perfNotReady(error)) return <Forward to="/performance" />;
  const review = r as Review | null;
  if (!review) notFound();
  const mine = review.employee_id === me.id;
  const manager = !mine && (review.manager_id === me.id || me.backup_for.includes(review.manager_id ?? ""));
  const exec = isExec(me);
  if (!mine && !manager && !exec && !me.is_hr && !me.is_admin) notFound();
  if (mine) return <Forward to="/performance" />;
  const [{ data: c }, { data: g }, { data: e }] = await Promise.all([
    db.from("perf_cycles").select("*").eq("id", review.cycle_id).maybeSingle(),
    db.from("perf_goals").select("*").eq("review_id", id).order("position"),
    db.from("profiles").select("full_name, designation").eq("id", review.employee_id).maybeSingle(),
  ]);
  const cycle = c as Cycle;
  const goals = (g ?? []) as Goal[];
  // HR sees goals and stage only. Ratings are for the manager and leadership.
  const seesRatings = manager || exec;
  return (
    <AppShell title={`${e?.full_name ?? "Employee"}`} description={`${cycle.name} · ${stageLabel[cycle.stage]} stage${e?.designation ? ` · ${e.designation}` : ""}`}
      actions={<Link href={exec || me.is_hr ? "/performance/cycles" : "/performance"} className={buttonClass({ variant: "secondary", size: "sm" })}>Back</Link>}>
      <div className="grid gap-4">
        <Card className="p-5"><p className="text-sm text-fg-secondary">Overall progress <b className="text-fg">{overallProgress(goals)}%</b>{review.goals_only ? " · Intern: goals only" : ""}</p></Card>
        <GoalsCard reviewId={id} goals={goals} mine={false} manager={manager} approved={!!review.goals_approved_at} stage={cycle.stage} />
        {manager && !review.goals_approved_at && cycle.stage === "goals" && <Card className="p-5"><Eyebrow>Approve these goals</Eyebrow><p className="my-2 text-sm text-muted">Weights must total 100%. Goals lock once approved.</p><ApproveGoals id={id} /></Card>}
        {seesRatings && !review.goals_only && review.self_done_at && (
          <Card className="p-5"><Eyebrow>Their self review</Eyebrow><p className="mt-2 text-sm text-fg">{review.self_rating}/5 · {ratingLabel[review.self_rating ?? 3]}</p><p className="mt-1 text-sm text-fg-secondary">{review.self_comment}</p></Card>
        )}
        {manager && !review.goals_only && managerCanSubmit(cycle.stage, review) && (
          <Card className="p-5">
            <Eyebrow>Your review</Eyebrow>
            {review.leadership_note && <p className="mt-2 text-sm text-danger">Sent back by leadership: {review.leadership_note}</p>}
            <div className="mt-3"><ManagerForm id={id} ratings={review.ratings} overall={review.overall} comment={review.manager_comment} suggestion={review.suggestion} /></div>
          </Card>
        )}
        {seesRatings && review.manager_done_at && (cycle.stage !== "manager") && (
          <>
            <ResultCard review={review} showSuggestion />
            {review.suggestion !== "none" && <Card className="p-4"><p className="text-sm text-fg-secondary">Manager suggests: <b className="text-fg">{suggestionLabel[review.suggestion]}</b></p>
              {review.suggestion === "pip" && manager && <Link href="/pip/new" className={`${buttonClass({ size: "sm" })} mt-2`}>Offer a PIP</Link>}</Card>}
          </>
        )}
        {manager && review.overall !== null && review.overall <= 2 && review.manager_done_at && <Card className="p-4"><p className="text-sm text-fg-secondary">The rating is 2 or below. You can <Link href="/pip/new" className="font-medium text-brand-fg underline">offer a PIP</Link> from the PIP & Review section.</p></Card>}
        {exec && cycle.stage === "leadership" && review.manager_done_at && !review.approved_at && <Card className="p-5"><Eyebrow>Your decision</Eyebrow><div className="mt-3"><LeadershipForm id={id} /></div></Card>}
        {review.approved_at && <Badge tone="success">Approved by leadership</Badge>}
      </div>
    </AppShell>
  );
}
