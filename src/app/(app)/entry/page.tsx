import { Forward } from "@/components/Forward";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import Link from "next/link";
import { Badge, Card, Eyebrow, Notice } from "@/components/ui";
import { DayPicker } from "@/components/DayPicker";
import { directory } from "@/lib/directory";
import { approvedLeaveOn, fullDayLeaveOn, halfDayLeaveOn, onLeaveText } from "@/lib/punches";
import { createClient, getProfile } from "@/lib/supabase/server";
import {
  BACKFILL_DAYS,
  MIN_DATE,
  addDays,
  dayOffReason,
  formatDay,
  isIsoDate,
  isWorkingDay,
  teamToday,
  type DayState,
  type DayStatus,
  type TaskStatus,
} from "@/lib/workday";
import { DayForm, type Project, type SavedDay } from "./form";

const minDate = (a: string, b: string) => (a < b ? a : b);

type DayRow = {
  id: string;
  work_date: string;
  status: DayStatus;
  note: string;
  state: DayState;
  review_note: string;
  review_tasks: { description: string; note: string }[] | null;
  tasks: {
    position: number;
    description: string;
    project_id: string | null;
    project_other: string;
    hours: number;
    status: TaskStatus;
    blocker: string;
  }[];
};

export default async function EntryPage({ searchParams }: { searchParams: Promise<{ date?: string; end?: string }> }) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  if (profile.role === "executive") return <Forward to="/reports" />;

  const today = teamToday();
  const { date: asked, end: askedEnd } = await searchParams;
  const date = isIsoDate(asked) && asked >= MIN_DATE && asked <= today ? asked : today;
  // The picker shows a week ending on `end`. By default that's today; for an older day, a week around it.
  const defaultEnd = date >= addDays(today, -(BACKFILL_DAYS - 1)) ? today : minDate(today, addDays(date, 3));
  const end = isIsoDate(askedEnd) && askedEnd <= today && askedEnd >= addDays(MIN_DATE, 6) ? askedEnd : defaultEnd;
  const oldest = addDays(end, -6);

  const supabase = await createClient();
  const [{ data: dayData }, { data: recentData }, { data: projectData }, { data: managerData }, { data: holidayData }, { data: weekHolidays }, { data: punchData }, leaveOn, { data: pendingData }] = await Promise.all([
    supabase
      .from("days")
      .select("id, work_date, status, note, state, review_note, review_tasks, tasks(position, description, project_id, project_other, hours, status, blocker)")
      .eq("user_id", profile.id)
      .eq("work_date", date)
      .maybeSingle(),
    supabase
      .from("days")
      .select("work_date, state")
      .eq("user_id", profile.id)
      .gte("work_date", oldest)
      .lte("work_date", end),
    supabase.from("projects").select("id, name, active").order("name"),
    profile.manager_id
      ? directory([profile.manager_id]).then((d) => ({ data: d[0] ?? null }))
      : Promise.resolve({ data: null }),
    supabase.from("holidays").select("name").eq("holiday_date", date).maybeSingle(),
    supabase.from("holidays").select("holiday_date").gte("holiday_date", oldest).lte("holiday_date", end),
    supabase.from("attendance_punches").select("work_mode, check_in_at").eq("user_id", profile.id).eq("work_date", date).maybeSingle(),
    approvedLeaveOn(supabase, profile.id, date),
    // Other days this month still waiting on you: drafts and days sent back.
    supabase
      .from("days")
      .select("work_date, state")
      .eq("user_id", profile.id)
      .in("state", ["draft", "returned"])
      .gte("work_date", `${today.slice(0, 7)}-01`)
      .lte("work_date", today)
      .order("work_date"),
  ]);
  const pending = ((pendingData ?? []) as { work_date: string; state: DayState }[]).filter((d) => d.work_date !== date);
  // A fresh day starts from what is already known: approved leave, else how you checked in.
  const punchMode = (punchData as { work_mode: string; check_in_at: string | null } | null)?.check_in_at
    ? (punchData as { work_mode: string }).work_mode
    : null;
  const suggested: DayStatus | null =
    leaveOn === "full" ? "full_day_leave" : leaveOn === "half" ? "half_day_leave" : punchMode === "wfh" ? "wfh" : punchMode === "office" ? "working" : null;
  const offReason = dayOffReason(date, (holidayData as { name: string } | null)?.name);

  const day = dayData as DayRow | null;
  const stateByDate = new Map((recentData ?? []).map((d) => [d.work_date as string, d.state as DayState]));
  const usedProjects = new Set(day?.tasks.map((t) => t.project_id) ?? []);
  const projects = ((projectData ?? []) as (Project & { active: boolean })[])
    .filter((p) => p.active || usedProjects.has(p.id))
    .map(({ id, name }) => ({ id, name }));
  const manager = managerData as { full_name: string; email: string } | null;

  // Any past day can be filled in; a submitted or approved one is locked.
  const editable = day ? day.state === "draft" || day.state === "returned" : true;
  const fullLeave = await fullDayLeaveOn(supabase, profile.id, date);
  const halfLeave = await halfDayLeaveOn(supabase, profile.id, date);

  const saved: SavedDay | null = day && {
    status: day.status,
    note: day.note,
    state: day.state,
    reviewNote: day.review_note,
    reviewTasks: day.review_tasks ?? [],
    tasks: [...day.tasks]
      .sort((a, b) => a.position - b.position)
      .map((t) => ({
        description: t.description,
        project_id: t.project_id ?? (t.project_other ? "other" : ""),
        project_other: t.project_other,
        hours: String(Number(t.hours)),
        status: t.status,
        blocker: t.blocker,
      })),
  };

  const holidaySet = new Set(((weekHolidays ?? []) as { holiday_date: string }[]).map((h) => h.holiday_date));
  const pick = Array.from({ length: 7 }, (_, i) => addDays(end, -(6 - i)));
  const href = (d: string, e: string) => {
    const params = new URLSearchParams();
    if (d !== today) params.set("date", d);
    if (e !== today) params.set("end", e);
    const qs = params.toString();
    return `/entry${qs ? `?${qs}` : ""}`;
  };
  const prevEnd = addDays(end, -7);
  const nextEnd = minDate(today, addDays(end, 7));
  const inView = pick.includes(today);

  return (
    <AppShell
      profile={profile}
      title={date === today ? "Today" : formatDay(date, { weekday: "long", day: "numeric", month: "long" })}
      description="Log what you worked on, with hours. Submit when your day is done."
    >
      <DayPicker
        today={today}
        current={date}
        days={pick.map((d) => ({
          date: d,
          href: href(d, end),
          state: stateByDate.get(d),
          off: holidaySet.has(d) ? "Holiday" : !isWorkingDay(d) ? "Week off" : undefined,
        }))}
        prevHref={href(date, prevEnd)}
        nextHref={end === today ? null : href(date, nextEnd)}
        todayHref={date === today && inView ? null : "/entry"}
        stateLabel={day?.state ?? null}
        isEditable={editable && !fullLeave}
      />

      {pending.length > 0 && (
        <Card className="mb-6 p-5">
          <Eyebrow>Needs your attention</Eyebrow>
          <p className="mt-1 text-md font-semibold text-fg">
            {pending.length === 1 ? "1 other timesheet" : `${pending.length} other timesheets`} to submit or fix
          </p>
          <ul className="mt-3 divide-y divide-line-subtle">
            {pending.map((d) => (
              <li key={d.work_date} className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-sm text-fg">
                  {formatDay(d.work_date, { weekday: "long", day: "numeric", month: "long" })}
                  <Badge tone={d.state === "returned" ? "warning" : "neutral"} className="ml-2">{d.state === "returned" ? "Sent back" : "Draft"}</Badge>
                </span>
                <Link
                  href={`/entry?date=${d.work_date}`}
                  className="rounded-full border border-line px-3 py-1 text-sm text-fg hover:bg-subtle"
                >
                  Complete
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {fullLeave && (
        <Notice tone="info" className="mb-4">
          {onLeaveText(fullLeave, "fill the timesheet")}
        </Notice>
      )}
      {/* On leave with nothing saved, the notice above is all there is to show. */}
      {!(fullLeave && !saved) && (
        <DayForm
          key={`${date}-${day?.state ?? "new"}`}
          date={date}
          saved={saved}
          editable={editable && !fullLeave}
          projects={projects}
          managerName={manager ? manager.full_name || manager.email : null}
          offReason={offReason}
          suggestedStatus={suggested}
          halfLeave={halfLeave}
          dateLabel={formatDay(date, { weekday: "long", day: "numeric", month: "long" })}
        />
      )}
    </AppShell>
  );
}
