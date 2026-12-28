import { Card, Eyebrow, cx } from "@/components/ui";
import { formatHours } from "@/lib/workday";

// The leadership "at a glance" block on /reports: one plain-language sentence,
// four numbers, the week by person, what needs a decision, and hours by project.

export type Cell = "approved" | "waiting" | "missing" | "leave" | "off" | "due" | "future";

export type BriefingData = {
  sentence: React.ReactNode;
  stats: { label: string; value: string; sub: string; tone?: "danger" | "warning" }[];
  week: { days: { label: string; date: string }[]; rows: { id: string; name: string; team: string; cells: Cell[] }[] };
  decisions: { title: string; sub: string }[];
  projects: { project: string; hours: number }[];
};

const cellStyle: Record<Cell, string> = {
  approved: "bg-success/70",
  waiting: "bg-warning/70",
  missing: "bg-danger/60",
  leave: "border border-line-subtle bg-subtle",
  off: "border border-dashed border-line-subtle",
  due: "border border-dashed border-line-subtle",
  future: "bg-subtle/50",
};
const cellName: Record<Cell, string> = {
  approved: "Approved",
  waiting: "Waiting",
  missing: "Missing",
  leave: "Leave",
  off: "Holiday",
  due: "Due today",
  future: "Upcoming",
};

export function LeadershipBriefing({ data }: { data: BriefingData }) {
  const max = Math.max(1, ...data.projects.map((p) => p.hours));
  return (
    <div className="space-y-4">
      <Card className="p-5 sm:p-6">
        <p className="text-xl font-semibold leading-snug text-fg sm:text-2xl">{data.sentence}</p>
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {data.stats.map((s) => (
            <div key={s.label} className="rounded-lg bg-subtle px-4 py-3">
              <dt className="text-2xs font-semibold uppercase tracking-wider text-muted">{s.label}</dt>
              <dd className={cx("text-2xl font-semibold", s.tone === "danger" ? "text-danger" : s.tone === "warning" ? "text-warning" : "text-fg")}>
                {s.value}
              </dd>
              <dd className="truncate text-xs text-muted">{s.sub}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="min-w-0 p-5 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <Eyebrow>This week, by person</Eyebrow>
            <div className="flex flex-wrap gap-3 text-xs text-muted">
              {(["approved", "waiting", "missing", "due", "leave"] as Cell[]).map((k) => (
                <span key={k} className="flex items-center gap-1.5">
                  <i className={cx("h-2.5 w-2.5 rounded-sm", cellStyle[k])} />
                  {cellName[k]}
                </span>
              ))}
            </div>
          </div>
          {data.week.rows.length === 0 ? (
            <p className="text-sm text-muted">No one to show yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <div className="grid min-w-[26rem] grid-cols-[minmax(7rem,11rem)_repeat(5,minmax(2rem,1fr))] items-center gap-x-2 gap-y-2">
                <span />
                {data.week.days.map((d) => (
                  <span key={d.date} className="text-center text-2xs uppercase text-muted">
                    {d.label}
                  </span>
                ))}
                {data.week.rows.map((r) => (
                  <div key={r.id} className="contents">
                    <span className="truncate text-sm text-fg">
                      {r.name} {r.team && <span className="text-xs text-muted">{r.team}</span>}
                    </span>
                    {r.cells.map((c, i) => (
                      <i key={i} title={`${r.name}, ${data.week.days[i].label}: ${cellName[c]}`} className={cx("h-6 rounded-md", cellStyle[c])} />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>

        <div className="min-w-0 space-y-4">
          <Card className="p-5">
            <Eyebrow className="mb-3">Needs your decision</Eyebrow>
            {data.decisions.length === 0 ? (
              <p className="text-sm text-muted">Nothing needs a decision right now.</p>
            ) : (
              <ul className="space-y-3 text-sm">
                {data.decisions.map((d, i) => (
                  <li key={i}>
                    <span className="font-medium text-fg">{d.title}</span>
                    <p className="text-xs text-muted">{d.sub}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="p-5">
            <Eyebrow className="mb-3">Hours by project</Eyebrow>
            {data.projects.length === 0 ? (
              <p className="text-sm text-muted">No hours approved yet.</p>
            ) : (
              <div className="space-y-3">
                {data.projects.map((p) => (
                  <div key={p.project}>
                    <div className="mb-1 flex justify-between gap-3 text-xs">
                      <span className="truncate text-fg">{p.project}</span>
                      <span className="shrink-0 text-muted">{formatHours(p.hours)}</span>
                    </div>
                    <div className="h-2 rounded-full bg-subtle">
                      <div className="h-2 rounded-full bg-primary" style={{ width: `${(p.hours / max) * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
