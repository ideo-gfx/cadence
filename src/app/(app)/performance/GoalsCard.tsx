import { Badge, Card, Eyebrow } from "@/components/ui";
import { categoryLabel, goalLabel, goalTone, overallProgress, weightTotal, type Goal } from "@/lib/performance";
import { GoalAdd, GoalControls } from "./Forms";

/** The goals list. `edit` = the employee or manager can still change the goals themselves (before approval). */
export function GoalsCard({ reviewId, goals, mine, manager, approved, stage }: { reviewId: string; goals: Goal[]; mine: boolean; manager: boolean; approved: boolean; stage: string }) {
  const editing = !approved && stage === "goals" && (mine || manager);
  const total = weightTotal(goals);
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <Eyebrow>Goals ({goals.length}) · weights total {total}%</Eyebrow>
        <Badge tone={approved ? "success" : "warning"}>{approved ? "Approved" : "Waiting for manager approval"}</Badge>
      </div>
      {goals.length === 0 && <p className="mt-3 text-sm text-muted">No goals yet.</p>}
      {goals.map((g) => (
        <div key={g.id} className="mt-3 border-t border-line-subtle pt-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-fg">{g.title}</p>
              <p className="text-xs text-muted">{categoryLabel(g.category)} · weight {g.weight}%{g.kpi ? " · KPI" : ""}</p>
            </div>
            <Badge tone={goalTone[g.status]}>{goalLabel[g.status]}</Badge>
          </div>
          <div className="mt-2 flex items-center gap-3">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-subtle"><div className="h-full rounded-full bg-primary" style={{ width: `${g.progress}%` }} /></div>
            <span className="w-10 text-right text-xs font-semibold text-fg">{g.progress}%</span>
          </div>
          {g.manager_note && <p className="mt-2 text-xs text-fg-secondary">Manager note: {g.manager_note}</p>}
          <GoalControls goal={g} mine={mine && approved} manager={manager && approved} locked={stage === "shared"} structure={editing} />
        </div>
      ))}
      {editing && <GoalAdd reviewId={reviewId} />}
    </Card>
  );
}

export const Progress = ({ goals }: { goals: Goal[] }) => <span>{overallProgress(goals)}%</span>;
