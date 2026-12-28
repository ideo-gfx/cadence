import { Forward } from "@/components/Forward";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, Eyebrow, buttonClass } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { STAGES, canRunCycles, dayLabel, isExec, nextStage, perfNotReady, ratingTone, seesCycles, stageLabel, type Cycle, type Review } from "@/lib/performance";
import { AdvanceButton, CycleForm } from "../Forms";

export default async function Cycles() {
  const me = await getProfile();
  if (!me) redirect("/");
  if (!seesCycles(me)) return <Forward to="/performance" />;
  const db = createAdminClient();
  const { data: cs, error } = await db.from("perf_cycles").select("*").order("created_at", { ascending: false });
  if (error && perfNotReady(error)) {
    return <AppShell title="Appraisal cycles"><EmptyState title="Performance isn't switched on yet">Run supabase/migrations/0040_performance.sql once in the Supabase SQL Editor, then refresh this page.</EmptyState></AppShell>;
  }
  const cycles = (cs ?? []) as Cycle[];
  const latest = cycles[0];
  const { data: rs } = latest ? await db.from("perf_reviews").select("*").eq("cycle_id", latest.id) : { data: [] };
  const reviews = (rs ?? []) as Review[];
  const { data: ps } = reviews.length ? await db.from("profiles").select("id, full_name").in("id", [...reviews.flatMap((r) => [r.employee_id, r.manager_id]).filter(Boolean) as string[]]) : { data: [] };
  const nm = (id: string | null) => ((ps ?? []) as { id: string; full_name: string }[]).find((p) => p.id === id)?.full_name ?? "—";
  const full = reviews.filter((r) => !r.goals_only);
  const rated = reviews.filter((r) => r.manager_done_at && r.overall);
  const exec = isExec(me);
  // Ratings are for leadership; HR sees the spread only as counts.
  const dist = (f: (n: number) => boolean) => rated.filter((r) => f(r.overall ?? 0)).length;
  const avg = rated.length ? (rated.reduce((s, r) => s + (r.overall ?? 0), 0) / rated.length).toFixed(1) : "—";
  const next = latest ? nextStage(latest.stage) : null;
  const pill = (ok: boolean, yes = "Done", no = "Pending") => <Badge tone={ok ? "success" : "warning"}>{ok ? yes : no}</Badge>;
  return (
    <AppShell title="Appraisal cycles" description={latest ? `${latest.name} · ${dayLabel(latest.start_date)} to ${dayLabel(latest.end_date)} · ${reviews.length} people` : "Open a cycle to start."}>
      <div className="grid gap-4">
        {canRunCycles(me) && <Card className="p-5"><Eyebrow>Open a new cycle</Eyebrow><div className="mt-3"><CycleForm /></div></Card>}
        {latest && (
          <>
            <Card className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  {STAGES.map((s) => (
                    <span key={s} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${s === latest.stage ? "bg-primary text-on-brand" : STAGES.indexOf(s) < STAGES.indexOf(latest.stage) ? "bg-success/12 text-success" : "bg-subtle text-muted"}`}>
                      {stageLabel[s]}{s === "goals" ? ` ${reviews.filter((r) => r.goals_approved_at).length}/${reviews.length}` : s === "self" ? ` ${full.filter((r) => r.self_done_at).length}/${full.length}` : s === "manager" ? ` ${full.filter((r) => r.manager_done_at).length}/${full.length}` : s === "leadership" ? ` ${full.filter((r) => r.approved_at).length}/${full.length}` : ""}
                    </span>
                  ))}
                </div>
                {canRunCycles(me) && next && <AdvanceButton id={latest.id} label={stageLabel[next]} />}
              </div>
            </Card>
            <div className="grid gap-3 sm:grid-cols-4">
              {[["Average rating", avg], ["Exceeds (4 to 5)", String(dist((n) => n >= 4))], ["Meets (3)", String(dist((n) => n === 3))], ["Needs improvement (1 to 2)", String(dist((n) => n <= 2))]].map(([k, v]) => (
                <Card key={k} className="p-4"><Eyebrow>{k}</Eyebrow><p className="mt-1 text-2xl font-bold text-fg">{v}</p></Card>
              ))}
            </div>
            <Card className="p-5">
              <Eyebrow>People ({reviews.length})</Eyebrow>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-muted"><th className="py-2">Person</th><th>Manager</th><th>Goals</th><th>Self</th><th>Manager</th><th>{exec ? "Rating" : "Leadership"}</th><th /></tr></thead>
                  <tbody>
                    {reviews.map((r) => (
                      <tr key={r.id} className="border-t border-line-subtle">
                        <td className="py-3 font-medium text-fg">{nm(r.employee_id)}{r.goals_only ? <span className="ml-2 text-xs text-muted">intern</span> : null}</td>
                        <td className="text-fg-secondary">{nm(r.manager_id)}</td>
                        <td>{pill(!!r.goals_approved_at, "Approved")}</td>
                        <td>{r.goals_only ? "—" : pill(!!r.self_done_at)}</td>
                        <td>{r.goals_only ? "—" : pill(!!r.manager_done_at)}</td>
                        <td>{r.goals_only ? "—" : exec ? (r.overall && r.manager_done_at ? <Badge tone={ratingTone(r.overall)}>{r.overall}/5{r.approved_at ? " · approved" : ""}</Badge> : "—") : pill(!!r.approved_at, "Approved")}</td>
                        <td className="text-right"><Link href={`/performance/${r.id}`} className={buttonClass({ size: "sm", variant: "secondary" })}>Open</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        )}
        {cycles.length > 1 && <Card className="p-5"><Eyebrow>Earlier cycles</Eyebrow>{cycles.slice(1).map((c) => <p key={c.id} className="mt-2 text-sm text-fg-secondary">{c.name} · {dayLabel(c.start_date)} to {dayLabel(c.end_date)} · {stageLabel[c.stage]}</p>)}</Card>}
      </div>
    </AppShell>
  );
}
