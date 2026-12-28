import { Forward } from "@/components/Forward";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { DayStrip } from "@/components/DayStrip";
import { LeadershipBriefing, type BriefingData, type Cell } from "@/components/LeadershipBriefing";
import { TaskList } from "@/components/TaskList";
import { Badge, Card, Eyebrow, cx } from "@/components/ui";
import { emailConfigured } from "@/lib/email";
import { buildReport, employedOn, type DailyReport, type ReportTeam } from "@/lib/report";
import { createClient, getProfile, homeFor } from "@/lib/supabase/server";
import { addDays, beforeCutoff, dayStatusLabel, formatDay, formatHours, isDayOff, isIsoDate, isWorkingDay, teamToday } from "@/lib/workday";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  if (profile.role !== "executive" && !profile.is_admin) return <Forward to={homeFor[profile.role]} />;

  const today = teamToday();
  const { date: asked } = await searchParams;
  const date = isIsoDate(asked) && asked <= today ? asked : today;

  const supabase = await createClient();
  const [report, { data: holiday }] = await Promise.all([
    buildReport(supabase, date, { today }),
    supabase.from("holidays").select("name").eq("holiday_date", date).maybeSingle(),
  ]);
  const briefing = await buildBriefing(supabase, report, date, today, !isWorkingDay(date) || !!holiday, holiday ? (holiday.name as string) : "Weekend");
  // No report goes out on weekends or company holidays, and nobody is expected to submit.
  const offDay = !isWorkingDay(date) || !!holiday;
  const offReason = holiday ? (holiday.name as string) : "Weekend";

  // The last ten working days, newest first.
  const strip: string[] = [];
  for (let d = today; strip.length < 10; d = addDays(d, -1)) if (isWorkingDay(d)) strip.push(d);
  if (!strip.includes(date)) strip.unshift(date);

  return (
    <AppShell
      profile={profile}
      title="Daily report"
      description={formatDay(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
    >
      <DayStrip
        today={today}
        current={date}
        days={strip.map((d) => ({
          date: d,
          href: d === today ? "/reports" : `/reports?date=${d}`,
          label: d === today ? "Live" : "Report",
        }))}
      />

      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={report.closed ? "success" : offDay ? "neutral" : "secondary"}>
            {report.closed ? "Sent at 10 PM" : offDay ? offReason : "In progress"}
          </Badge>
          {!report.closed && (
            <span className="text-xs text-muted">
              {offDay
                ? "Not a working day, so no report goes out and nobody needs to submit. Anything approved now goes in the next report."
                : date === today
                  ? "Closes at 10 PM. This shows what's approved so far."
                  : "No report went out for this day."}
            </span>
          )}
          {profile.is_admin && !emailConfigured() && (
            <span className="text-xs text-muted sm:ml-auto">Email is off until Resend is set up.</span>
          )}
        </div>
      </Card>

      <LeadershipBriefing data={briefing} />

      <h2 className="mt-10 text-sm font-semibold text-fg-secondary">Details by team</h2>
      {report.teams.map((team) => (
        <TeamSection key={team.managerName} team={team} offDay={offDay} due={date === today && beforeCutoff()} />
      ))}

      {report.late.length > 0 && (
        <section className="mt-10">
          <Eyebrow>Late approvals</Eyebrow>
          <p className="mt-1 text-sm text-fg-secondary">Earlier days approved after their own report went out.</p>
          <Card className="mt-3 overflow-hidden">
            <ul className="divide-y divide-line-subtle">
              {report.late.map((p) => (
                <li key={`${p.id}-${p.workDate}`} className="flex flex-wrap items-baseline gap-x-3 px-4 py-3">
                  <span className="text-sm font-medium text-fg">{p.name}</span>
                  <span className="text-sm text-muted">{formatDay(p.workDate)}</span>
                  <span className="ml-auto text-sm text-fg">
                    {p.tasks.length ? formatHours(p.hours) : p.status ? dayStatusLabel[p.status] : ""}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}
    </AppShell>
  );
}

function TeamSection({ team, offDay, due }: { team: ReportTeam; offDay: boolean; due: boolean }) {
  const working = team.approved.filter((p) => !team.onLeave.includes(p));
  const notSubmitted = offDay ? [] : team.notSubmitted;
  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-fg">{team.managerName}</h2>
        <span className="text-sm text-fg-secondary">
          {team.approved.length} of {team.people.length} approved · {formatHours(team.hours)}
        </span>
      </div>

      {working.length > 0 && (
        <Card className="mt-3 overflow-hidden">
          <ul className="divide-y divide-line-subtle">
            {working.map((p) => (
              <li key={p.id}>
                <div className="flex flex-wrap items-baseline gap-x-3 px-4 pt-3">
                  <span className="text-sm font-medium text-fg">{p.name}</span>
                  {p.status && p.status !== "working" && <span className="text-xs text-muted">{dayStatusLabel[p.status]}</span>}
                  <span className="ml-auto text-sm font-medium text-fg">{formatHours(p.hours)}</span>
                </div>
                <TaskList tasks={p.tasks} />
                {p.note && <p className="px-4 pb-3 text-xs text-fg-secondary">Note: {p.note}</p>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Minis>
        {team.projectHours.length > 0 && (
          <Mini title="Hours by project">
            {team.projectHours.map((p) => (
              <li key={p.project} className="flex justify-between gap-3">
                <span>{p.project}</span>
                <span className="font-medium">{formatHours(p.hours)}</span>
              </li>
            ))}
          </Mini>
        )}
        {team.blockers.length > 0 && (
          <Mini title="Blockers">
            {team.blockers.map((b, i) => (
              <li key={i}>
                <span className="font-medium">{b.person}</span>, {b.description}: <span className="text-danger">{b.blocker}</span>
              </li>
            ))}
          </Mini>
        )}
        {team.onLeave.length > 0 && (
          <Mini title="On leave">
            {team.onLeave.map((p) => (
              <li key={p.id}>
                {p.name} <span className="text-muted">({dayStatusLabel[p.status!]})</span>
              </li>
            ))}
          </Mini>
        )}
        {(team.waiting.length > 0 || notSubmitted.length > 0) && (
          <Mini title="Not in the report yet">
            {team.waiting.map((p) => (
              <li key={p.id}>
                {p.name} <span className="text-muted">(waiting for approval)</span>
              </li>
            ))}
            {notSubmitted.map((p) => (
              <li key={p.id}>
                {p.name} <span className="text-muted">({due ? "due by 10 PM" : "not submitted"})</span>
              </li>
            ))}
          </Mini>
        )}
      </Minis>
    </section>
  );
}

/** Two cards per row, and a lone last card fills the row so nothing sits half-empty. */
function Minis({ children }: { children: React.ReactNode }) {
  const cards = (Array.isArray(children) ? children : [children]).filter(Boolean);
  if (cards.length === 0) return null;
  return (
    <div className="mt-4 grid gap-4 sm:grid-cols-2">
      {cards.map((c, i) => (
        <div key={i} className={cx("min-w-0", i === cards.length - 1 && cards.length % 2 === 1 && "sm:col-span-2")}>
          {c}
        </div>
      ))}
    </div>
  );
}

function Mini({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="h-full p-4">
      <Eyebrow>{title}</Eyebrow>
      <ul className="mt-2 space-y-1 text-sm text-fg">{children}</ul>
    </Card>
  );
}

async function buildBriefing(
  supabase: Awaited<ReturnType<typeof createClient>>,
  report: DailyReport,
  date: string,
  today: string,
  offDay: boolean,
  offReason: string,
): Promise<BriefingData> {
  const t = report.totals;
  // Monday to Friday of the week that holds this date.
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
  const monday = addDays(date, 1 - dow);
  const weekDates = [0, 1, 2, 3, 4].map((i) => addDays(monday, i));

  const people = report.teams.flatMap((tm) => tm.people.map((p) => ({ p, team: tm.managerName.replace(/'s team$/, "") })));
  const nameById = new Map(people.map(({ p }) => [p.id, p.name]));
  const personById = new Map(people.map(({ p }) => [p.id, p]));

  const [{ data: weekDays }, { data: weekHolidays }, { data: pending }] = await Promise.all([
    supabase.from("days").select("user_id, work_date, state, status").gte("work_date", weekDates[0]).lte("work_date", weekDates[4]),
    supabase.from("holidays").select("holiday_date").gte("holiday_date", weekDates[0]).lte("holiday_date", weekDates[4]),
    supabase.from("leave_requests").select("user_id, starts_on, days").eq("state", "pending").order("starts_on").limit(5),
  ]);
  const dayAt = new Map((weekDays ?? []).map((d) => [`${d.user_id}|${d.work_date}`, d]));
  const holidaySet = new Set((weekHolidays ?? []).map((h) => h.holiday_date as string));

  const cellFor = (id: string, d: string): Cell => {
    if (holidaySet.has(d)) return "off";
    if (d > today) return "future";
    const day = dayAt.get(`${id}|${d}`);
    if (day?.state === "approved") return day.status && isDayOff(day.status) ? "leave" : "approved";
    if (day?.state === "submitted") return "waiting";
    const person = personById.get(id);
    if (person && !employedOn(person, d)) return "off";
    return d === today && beforeCutoff() ? "due" : "missing";
  };

  const blockers = report.teams.flatMap((tm) => tm.blockers);
  const projects = new Map<string, number>();
  for (const tm of report.teams) for (const p of tm.projectHours) projects.set(p.project, (projects.get(p.project) ?? 0) + p.hours);
  const projectList = [...projects.entries()].map(([project, hours]) => ({ project, hours })).sort((a, b) => b.hours - a.hours).slice(0, 6);

  const leaveNames = report.teams.flatMap((tm) => tm.onLeave.map((p) => p.name));
  const em = (x: React.ReactNode) => <span className="text-brand-fg">{x}</span>;
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

  const sentence = offDay ? (
    <>
      {offReason}: not a working day, so no report goes out. {t.approved > 0 && <>{em(formatHours(t.hours))} approved so far goes in the next report.</>}
    </>
  ) : (
    <>
      {em(`${t.approved} of ${t.people}`)} people are approved with {em(formatHours(t.hours))} logged across {plural(projectList.length, "project")}.{" "}
      {blockers.length > 0 ? <span className="text-danger">{plural(blockers.length, "blocker")}</span> : "No blockers"}
      {blockers.length > 0 ? " need a decision" : ""}
      {t.onLeave > 0 ? <>, and {plural(t.onLeave, "person").replace("persons", "people")} on leave</> : ""}.
    </>
  );

  const decisions: BriefingData["decisions"] = [
    ...blockers.slice(0, 4).map((b) => ({ title: b.description || "Blocked task", sub: `${b.person}${b.blocker ? `: ${b.blocker}` : ""}` })),
    ...(pending ?? []).map((l) => ({
      title: `Leave: ${nameById.get(l.user_id as string) ?? "Someone"}, ${Number(l.days)} day${Number(l.days) === 1 ? "" : "s"}`,
      sub: `From ${formatDay(l.starts_on as string)}, waiting for approval`,
    })),
  ];

  return {
    sentence,
    stats: [
      { label: "Approved", value: `${t.approved} / ${t.people}`, sub: t.waiting ? `${t.waiting} waiting for a manager` : "Nobody waiting" },
      { label: "Hours", value: formatHours(t.hours), sub: t.approved ? `avg ${formatHours(Math.round((t.hours / t.approved) * 10) / 10)} each` : "None yet" },
      { label: "Blockers", value: String(blockers.length), sub: blockers.length ? "Needs you" : "All clear", tone: blockers.length ? "danger" : undefined },
      { label: "On leave", value: String(t.onLeave), sub: leaveNames.length ? leaveNames.slice(0, 2).join(", ") : "Everyone in" },
    ],
    week: {
      days: weekDates.map((d) => ({ date: d, label: formatDay(d, { weekday: "short" }) })),
      rows: people
        .map(({ p, team }) => ({ id: p.id, name: p.name, team, cells: weekDates.map((d) => cellFor(p.id, d)) }))
        .sort((a, b) => a.team.localeCompare(b.team) || a.name.localeCompare(b.name)),
    },
    decisions,
    projects: projectList,
  };
}
