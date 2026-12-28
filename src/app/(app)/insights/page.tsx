import { Forward } from "@/components/Forward";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { PendingLabel } from "@/components/NavLink";
import { Card, EmptyState, Eyebrow, cx } from "@/components/ui";
import { createClient, getProfile, homeFor, type Profile } from "@/lib/supabase/server";
import { treeBelow } from "@/lib/team";
import { TEAM_TIME_ZONE, addDays, formatDay, formatHours, isWorkingDay, teamToday, type DayState, type DayStatus, type TaskStatus } from "@/lib/workday";

type Range = "this-week" | "last-week" | "this-month" | "last-month";
const rangeLabel: Record<Range, string> = {
  "this-week": "This week",
  "last-week": "Last week",
  "this-month": "This month",
  "last-month": "Last month",
};

/** First and last date of a range; the end never goes past today. */
function bounds(range: Range, today: string): { from: string; to: string } {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay() || 7; // 1 = Monday
  const monday = addDays(today, 1 - dow);
  if (range === "this-week") return { from: monday, to: today };
  if (range === "last-week") return { from: addDays(monday, -7), to: addDays(monday, -1) };
  const first = `${today.slice(0, 7)}-01`;
  if (range === "this-month") return { from: first, to: today };
  const lastOfPrev = addDays(first, -1);
  return { from: `${lastOfPrev.slice(0, 7)}-01`, to: lastOfPrev };
}

type DayRow = {
  user_id: string;
  work_date: string;
  status: DayStatus;
  state: DayState;
  submitted_at: string | null;
  tasks: { hours: number; status: TaskStatus; project_other: string; projects: { name: string } | null }[];
};

type PersonStats = {
  id: string;
  name: string;
  hours: number;
  logged: number;
  leave: number;
  missing: number;
  blocked: number;
  onTime: number;
};

const dateInTeamZone = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TEAM_TIME_ZONE }).format(new Date(iso));

export default async function InsightsPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  if (profile.role === "employee" && !profile.is_admin) return <Forward to={homeFor[profile.role]} />;

  const { range: asked } = await searchParams;
  const range: Range = asked && asked in rangeLabel ? (asked as Range) : "this-week";
  const today = teamToday();
  const { from, to } = bounds(range, today);

  const supabase = await createClient();
  const [{ data: peopleData }, { data: holidayData }] = await Promise.all([
    supabase.from("profiles").select("*").eq("active", true).neq("role", "executive").order("full_name"),
    supabase.from("holidays").select("holiday_date").gte("holiday_date", from).lte("holiday_date", to),
  ]);
  const visible = (peopleData ?? []) as Profile[];
  // Leadership and admins see everyone; managers see everyone under them.
  const everyone = profile.role === "executive" || profile.is_admin;
  const tree = treeBelow(profile.id, visible);
  const people = everyone ? visible : visible.filter((p) => tree.has(p.id));
  const ids = people.map((p) => p.id);

  const { data: dayData } = await supabase
    .from("days")
    .select("user_id, work_date, status, state, submitted_at, tasks(hours, status, project_other, projects(name))")
    .gte("work_date", from)
    .lte("work_date", to)
    .in("user_id", ids);
  const days = (dayData ?? []) as unknown as DayRow[];

  const holidays = new Set((holidayData ?? []).map((h) => h.holiday_date as string));
  const workingDays: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isWorkingDay(d) && !holidays.has(d)) workingDays.push(d);

  const stats = new Map<string, PersonStats>(
    people.map((p) => [p.id, { id: p.id, name: p.full_name || p.email, hours: 0, logged: 0, leave: 0, missing: 0, blocked: 0, onTime: 0 }]),
  );
  const projectHours = new Map<string, number>();
  const accounted = new Map<string, Set<string>>(); // person -> dates submitted or on leave

  for (const d of days) {
    const s = stats.get(d.user_id);
    if (!s) continue;
    const done = d.state === "submitted" || d.state === "approved";
    if (d.status === "full_day_leave") s.leave += 1;
    if (d.status === "half_day_leave") s.leave += 0.5;
    if (!done) continue;
    if (!accounted.has(d.user_id)) accounted.set(d.user_id, new Set());
    accounted.get(d.user_id)!.add(d.work_date);
    if (d.status !== "full_day_leave" && d.status !== "holiday") {
      s.logged += 1;
      if (d.submitted_at && dateInTeamZone(d.submitted_at) <= d.work_date) s.onTime += 1;
    }
    for (const t of d.tasks) {
      const h = Number(t.hours);
      s.hours += h;
      if (t.status === "blocked") s.blocked += 1;
      const project = t.projects?.name || t.project_other || "No project";
      projectHours.set(project, (projectHours.get(project) ?? 0) + h);
    }
  }
  for (const s of stats.values()) {
    const seen = accounted.get(s.id) ?? new Set();
    s.missing = workingDays.filter((d) => !seen.has(d) && d < today).length;
  }

  const rows = [...stats.values()];
  const total = rows.reduce(
    (t, s) => ({
      hours: t.hours + s.hours,
      logged: t.logged + s.logged,
      leave: t.leave + s.leave,
      missing: t.missing + s.missing,
      onTime: t.onTime + s.onTime,
    }),
    { hours: 0, logged: 0, leave: 0, missing: 0, onTime: 0 },
  );
  const avg = total.logged ? total.hours / total.logged : 0;
  const onTimePct = total.logged ? Math.round((total.onTime / total.logged) * 100) : null;
  const projects = [...projectHours.entries()].sort((a, b) => b[1] - a[1]);
  const maxProject = projects[0]?.[1] ?? 0;

  return (
    <AppShell
      title="Insights"
      description={`${everyone ? "Everyone" : "Your team"}, ${formatDay(from, { day: "numeric", month: "short" })} to ${formatDay(to, { day: "numeric", month: "short", year: "numeric" })}.`}
    >
      <nav className="mb-6 flex flex-wrap gap-1" aria-label="Choose a period">
        {(Object.keys(rangeLabel) as Range[]).map((r) => (
          <Link
            key={r}
            href={r === "this-week" ? "/insights" : `/insights?range=${r}`}
            aria-current={r === range ? "page" : undefined}
            className={cx(
              "relative rounded-lg px-3 py-1.5 text-sm font-medium transition-[color,background-color,transform] duration-100 active:scale-[0.97]",
              r === range ? "bg-primary-light text-brand-fg" : "text-fg-secondary hover:bg-hover hover:text-fg",
            )}
          >
            <PendingLabel>{rangeLabel[r]}</PendingLabel>
          </Link>
        ))}
      </nav>

      {people.length === 0 ? (
        <EmptyState title="Nobody to show yet">Once people report to you, their hours and days show up here.</EmptyState>
      ) : (
        <>
          <Card className="p-5">
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Hours logged" value={formatHours(total.hours)} />
              <Stat label="Average per working day" value={formatHours(Math.round(avg * 4) / 4)} />
              <Stat
                label="Submitted the same day"
                value={onTimePct === null ? "—" : `${onTimePct}%`}
                hint={`${total.missing} day${total.missing === 1 ? "" : "s"} missing`}
              />
              <Stat label="Leave taken" value={`${total.leave} day${total.leave === 1 ? "" : "s"}`} />
            </dl>
          </Card>

          <section className="mt-10">
            <Eyebrow>Hours by project</Eyebrow>
            {projects.length === 0 ? (
              <p className="mt-3 text-sm text-muted">No hours submitted in this period yet.</p>
            ) : (
              <Card className="mt-3 p-5">
                <ul className="space-y-3">
                  {projects.map(([name, hours]) => (
                    <li key={name} title={`${name}: ${formatHours(hours)}`} className="grid grid-cols-[minmax(0,10rem)_1fr_3.5rem] items-center gap-3">
                      <span className="truncate text-sm text-fg">{name}</span>
                      <span className="h-2 rounded-full bg-subtle">
                        <span
                          className="block h-2 rounded-full bg-primary"
                          style={{ width: `${Math.max(2, (hours / maxProject) * 100)}%` }}
                        />
                      </span>
                      <span className="text-right text-sm font-medium text-fg">{formatHours(hours)}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </section>

          <section className="mt-10">
            <Eyebrow>By person</Eyebrow>
            <Card className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[34rem] text-left text-sm">
                <thead>
                  <tr className="border-b border-line-subtle text-xs text-muted">
                    <th className="p-3 font-medium">Person</th>
                    <th className="p-3 text-right font-medium">Hours</th>
                    <th className="p-3 text-right font-medium">Days logged</th>
                    <th className="p-3 text-right font-medium">Missing</th>
                    <th className="p-3 text-right font-medium">Leave</th>
                    <th className="p-3 text-right font-medium">Blocked tasks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {rows.map((s) => (
                    <tr key={s.id}>
                      <td className="p-3 text-fg">{s.name}</td>
                      <td className="p-3 text-right text-fg">{formatHours(s.hours)}</td>
                      <td className="p-3 text-right text-fg-secondary">{s.logged}</td>
                      <td className={cx("p-3 text-right", s.missing ? "font-medium text-warning" : "text-fg-secondary")}>{s.missing}</td>
                      <td className="p-3 text-right text-fg-secondary">{s.leave}</td>
                      <td className={cx("p-3 text-right", s.blocked ? "text-danger" : "text-fg-secondary")}>{s.blocked}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <p className="mt-3 text-xs text-muted">
              Counts submitted and approved days. Missing means a past working day with nothing submitted and no leave.
              {workingDays.length > 0 && ` ${workingDays.length} working day${workingDays.length === 1 ? "" : "s"} in this period.`}
            </p>
          </section>
        </>
      )}
    </AppShell>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 text-xl font-semibold text-fg">{value}</dd>
      {hint && <dd className="text-xs text-fg-secondary">{hint}</dd>}
    </div>
  );
}
