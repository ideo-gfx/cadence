import type { SupabaseClient } from "@supabase/supabase-js";
import { directory } from "@/lib/directory";
import { toProject, toUtil, budgetUsed, BUDGET_WARN, type ProjectRowData, type UtilRow } from "@/lib/billing";
import { leaveYearOf } from "@/lib/leave";
import { fmtTime, isLate, lateByMinutes, hm, workedHours, type AttendanceSettings, type Punch } from "@/lib/punches";
import { seesAllAttendance, type Profile } from "@/lib/supabase/server";
import { treeBelow } from "@/lib/team";
import { addDays, formatDay, isWorkingDay, WORKDAY_HOURS } from "@/lib/workday";

// Numbers for the Home page. Everything is read through the signed-in person's
// own access (RLS), so each level only ever sees what it is allowed to.

export type HomeLevel = "admin" | "leadership" | "hr" | "manager" | "employee" | "intern";
export type Tone = "success" | "info" | "secondary" | "warning" | "neutral" | "danger";

export type Delta = { text: string; good: boolean };
export type Kpi = { label: string; value: string; note: string; progress?: number; tone?: "ok" | "warn"; tag?: string; delta?: Delta; href: string };
export type Bar = { label: string; value: number };

export type Panel =
  | { kind: "list"; title: string; link?: { label: string; href: string }; rows: { text: string; href: string }[]; empty: string }
  | { kind: "people"; title: string; link?: { label: string; href: string }; rows: { name: string; label: string; tone: Tone }[]; empty: string }
  | { kind: "bars"; title: string; link?: { label: string; href: string }; rows: { label: string; pct: number; text: string; warn?: boolean }[]; empty: string }
  | { kind: "chart"; title: string; unit: string; bars: Bar[] }
  | { kind: "week"; title: string; link: { label: string; href: string }; days: { label: string; hours: string; state: string; tone: Tone; today: boolean }[] }
  | { kind: "when"; title: string; rows: { when: string; text: string; tone: Tone }[]; empty: string };

export type HomeData = {
  level: HomeLevel;
  today: string;
  settings: AttendanceSettings | null;
  mine: Punch | null;
  workedToday: number;
  lateBy: string | null;
  kpis: Kpi[];
  attention: { text: string; href: string }[];
  panels: Panel[];
};

/** The highest level a person holds decides which numbers lead the page. */
export function levelOf(p: Profile): HomeLevel {
  if (p.is_admin) return "admin";
  if (p.role === "executive") return "leadership";
  if (p.is_hr) return "hr";
  if (p.role === "manager" || p.backup_for.length > 0) return "manager";
  if (p.is_intern) return "intern";
  return "employee";
}

export const levelLabel: Record<HomeLevel, string> = {
  admin: "Company and access",
  leadership: "The whole company",
  hr: "People and leave",
  manager: "Your team",
  employee: "Your day and week",
  intern: "Your day and week",
};

const mondayOf = (date: string) => {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((dow + 6) % 7));
};
const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const first = (p: { full_name: string; email: string }) => (p.full_name || p.email).split(/[ @]/)[0];
const short = (d: string) => formatDay(d, { day: "numeric", month: "short" });
const range = (a: string, b: string) => (a === b ? short(a) : `${short(a)} to ${short(b)}`);
const round1 = (n: number) => Math.round(n * 10) / 10;
const delta = (now: number, before: number, unit: string, label: string, lowerIsBetter = false): Delta | undefined => {
  const d = round1(now - before);
  if (d === 0) return undefined;
  return { text: `${d > 0 ? "▲" : "▼"} ${Math.abs(d)}${unit} ${label}`, good: lowerIsBetter ? d < 0 : d > 0 };
};

type Tree = Profile[];
/** People grouped under each manager, for "by team" bars. */
function teams(people: Tree) {
  const byManager = new Map<string, Profile[]>();
  for (const p of people) if (p.manager_id) byManager.set(p.manager_id, [...(byManager.get(p.manager_id) ?? []), p]);
  return [...byManager.entries()]
    .map(([id, members]) => ({ name: people.find((x) => x.id === id) ? `${first(people.find((x) => x.id === id)!)}'s team` : "Team", members }))
    .filter((t) => t.members.length > 0);
}

export async function loadHome(supabase: SupabaseClient, me: Profile, today: string): Promise<HomeData> {
  const level = levelOf(me);
  const monthStart = `${today.slice(0, 7)}-01`;
  const weekStart = mondayOf(today);
  const lastWeekStart = addDays(weekStart, -7);
  const from = [monthStart, lastWeekStart, addDays(today, -6)].sort()[0];
  const ahead = addDays(today, 14);

  const [settingsRes, punchRes, peopleRes, myDaysRes, holRes, holNextRes, leaveBalRes] = await Promise.all([
    supabase.from("attendance_settings").select("*").eq("id", 1).maybeSingle(),
    supabase.from("attendance_punches").select("*").gte("work_date", from).lte("work_date", today),
    supabase.from("profiles").select("*"),
    supabase.from("days").select("work_date, state, status, tasks(hours)").eq("user_id", me.id).gte("work_date", from),
    supabase.from("holidays").select("holiday_date").gte("holiday_date", monthStart).lte("holiday_date", today),
    supabase.from("holidays").select("holiday_date, name").gt("holiday_date", today).lte("holiday_date", addDays(today, 45)).order("holiday_date"),
    supabase.rpc("leave_balance", { p_year: leaveYearOf(today) }),
  ]);
  const settings = (settingsRes.data as AttendanceSettings | null) ?? null;
  const punches = ((punchRes.data ?? []) as Punch[]).filter((p) => p.check_in_at);
  const people = ((peopleRes.data ?? []) as Profile[]).filter((p) => p.active !== false);
  const holidays = new Set(((holRes.data ?? []) as { holiday_date: string }[]).map((h) => h.holiday_date));
  const nextHolidays = (holNextRes.data ?? []) as { holiday_date: string; name: string }[];
  const myDays = (myDaysRes.data ?? []) as { work_date: string; state: string; status: string; tasks: { hours: number }[] }[];
  const hoursOf = (d: { tasks: { hours: number }[] }) => d.tasks.reduce((s, t) => s + Number(t.hours), 0);
  const nameOf = new Map(people.map((p) => [p.id, first(p)]));
  if (me.manager_id && !nameOf.has(me.manager_id)) {
    const [boss] = await directory([me.manager_id]);
    if (boss) nameOf.set(boss.id, first(boss as unknown as Profile));
  }

  const mine = punches.find((p) => p.user_id === me.id && p.work_date === today) ?? null;
  const workedToday = mine ? workedHours(mine) : 0;
  const lateBy = mine && settings && isLate(mine, settings) ? hm(lateByMinutes(mine, settings) / 60) : null;

  // Who each level looks at.
  const everyone = seesAllAttendance(me) || level === "leadership" || level === "hr" || level === "admin";
  const scopeIds = everyone ? new Set(people.map((p) => p.id)) : treeBelow(me.id, people);
  if (level === "employee" || level === "intern") scopeIds.clear();
  if (level !== "employee" && level !== "intern" && level !== "manager") scopeIds.delete(me.id);
  const scope = people.filter((p) => scopeIds.has(p.id));
  const scopePunches = punches.filter((p) => scopeIds.has(p.user_id));
  const todayPunches = scopePunches.filter((p) => p.work_date === today);
  const late = settings ? todayPunches.filter((p) => isLate(p, settings)).length : 0;
  const wfhToday = todayPunches.filter((p) => p.work_mode === "wfh").length;
  const presentIds = new Set(todayPunches.map((p) => p.user_id));
  const sameDayLastWeek = addDays(today, -7);
  const presentLastWeek = new Set(scopePunches.filter((p) => p.work_date === sameDayLastWeek).map((p) => p.user_id)).size;

  const isLeader = level !== "employee" && level !== "intern";
  const none = Promise.resolve({ data: [] as unknown[] });
  const [leaveToday, leaveWaiting, daysWaiting, regsWaiting, leaveSoon, changeReqs, myWeekLeave] = await Promise.all([
    isLeader ? supabase.from("leave_requests").select("user_id, starts_on, ends_on").eq("state", "approved").lte("starts_on", today).gte("ends_on", today) : none,
    isLeader ? supabase.from("leave_requests").select("id, user_id, starts_on, ends_on, manager_approved_at, created_at").eq("state", "pending") : none,
    isLeader ? supabase.from("days").select("user_id, work_date").eq("state", "submitted") : none,
    isLeader ? supabase.from("attendance_regularisations").select("user_id, work_date").eq("state", "pending") : none,
    supabase.from("leave_requests").select("user_id, starts_on, ends_on").eq("state", "approved").gt("starts_on", today).lte("starts_on", ahead).order("starts_on"),
    level === "admin" ? supabase.from("profile_change_requests").select("id").eq("state", "pending") : none,
    supabase.from("leave_requests").select("starts_on, ends_on").eq("user_id", me.id).eq("state", "approved").lte("starts_on", addDays(weekStart, 4)).gte("ends_on", weekStart),
  ]);
  type L = { user_id: string; starts_on: string; ends_on: string };
  const inScope = (r: { user_id: string }) => scopeIds.has(r.user_id);
  const leaveNow = ((leaveToday.data ?? []) as L[]).filter(inScope);
  const onLeave = leaveNow.length;
  const onLeaveIds = new Set(leaveNow.map((l) => l.user_id));
  const leavePending = ((leaveWaiting.data ?? []) as (L & { manager_approved_at: string | null; created_at: string })[]).filter(inScope);
  const leaveForManager = leavePending.filter((l) => !l.manager_approved_at);
  const leaveForHr = leavePending.filter((l) => l.manager_approved_at);
  const dayWaiting = ((daysWaiting.data ?? []) as { user_id: string; work_date: string }[]).filter(inScope);
  const regWaiting = ((regsWaiting.data ?? []) as { user_id: string; work_date: string }[]).filter(inScope);
  const dayApprovals = dayWaiting.length;
  const regApprovals = regWaiting.length;
  const upcomingLeave = ((leaveSoon.data ?? []) as L[]).filter((l) => (isLeader ? inScope(l) : l.user_id === me.id));
  const profileChanges = ((changeReqs.data ?? []) as unknown[]).length;
  const working = scope.length;

  // Week and month figures about me.
  const weekDays = myDays.filter((d) => d.work_date >= weekStart);
  const weekHours = weekDays.reduce((s, d) => s + hoursOf(d), 0);
  const lastWeekHours = myDays.filter((d) => d.work_date >= lastWeekStart && d.work_date < weekStart).reduce((s, d) => s + hoursOf(d), 0);
  const weekTarget = WORKDAY_HOURS * 5;
  const missing = myDays.filter((d) => d.work_date >= monthStart && (d.state === "draft" || d.state === "returned")).length;
  const oldestPending = myDays.filter((d) => d.work_date >= monthStart && (d.state === "draft" || d.state === "returned")).map((d) => d.work_date).sort()[0];
  const myMonthPunches = punches.filter((p) => p.user_id === me.id && p.work_date >= monthStart);
  const onTime = settings ? myMonthPunches.filter((p) => !isLate(p, settings)).length : myMonthPunches.length;
  const balances = (leaveBalRes.data ?? []) as { leave_type: string; allowance: number | null; used: number; pending: number; adjusted?: number }[];
  const left = balances
    .filter((b) => b.allowance != null)
    .map((b) => ({ type: b.leave_type, left: Math.max(0, Number(b.allowance) + Number(b.adjusted ?? 0) - Number(b.used) - Number(b.pending)), total: Number(b.allowance) + Number(b.adjusted ?? 0) }));
  const leaveLeft = left.reduce((s, b) => s + b.left, 0);
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

  // ---- shared panels
  const days7 = (): Bar[] => {
    const out: Bar[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = addDays(today, -i);
      const label = i === 0 ? "Today" : new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)).slice(0, 3);
      const value = isLeader
        ? new Set(scopePunches.filter((p) => p.work_date === d).map((p) => p.user_id)).size
        : round1(myDays.filter((x) => x.work_date === d).reduce((s, x) => s + hoursOf(x), 0));
      out.push({ label, value });
    }
    return out;
  };
  const checkedChart: Panel = { kind: "chart", title: isLeader ? "People checked in, last 7 days" : "My hours, last 7 days", unit: isLeader ? "" : "h", bars: days7() };

  const comingUp = (extra: { when: string; text: string; tone: Tone }[] = []): Panel => ({
    kind: "when",
    title: "Coming up",
    empty: "Nothing coming up",
    rows: [
      ...upcomingLeave.slice(0, 3).map((l) => ({ when: range(l.starts_on, l.ends_on), text: l.user_id === me.id ? "Your leave" : `${nameOf.get(l.user_id) ?? "Someone"} on leave`, tone: "warning" as Tone })),
      ...nextHolidays.slice(0, 2).map((h) => ({ when: formatDay(h.holiday_date, { weekday: "short", day: "numeric", month: "short" }), text: `${h.name} (holiday)`, tone: "warning" as Tone })),
      ...extra,
    ].slice(0, 5),
  });

  const weekStrip = (): Panel => {
    const strip = [];
    for (let i = 0; i < 5; i++) {
      const d = addDays(weekStart, i);
      const rec = myDays.find((x) => x.work_date === d);
      const label = formatDay(d, { weekday: "short" });
      let state = "Not yet";
      let tone: Tone = "neutral";
      let hrs = "–";
      if (rec) {
        hrs = `${round1(hoursOf(rec))}h`;
        state = rec.state === "approved" ? "Approved" : rec.state === "submitted" ? "Submitted" : rec.state === "returned" ? "Sent back" : "Draft";
        tone = rec.state === "approved" ? "success" : rec.state === "submitted" ? "info" : "warning";
      } else if (((myWeekLeave.data ?? []) as { starts_on: string; ends_on: string }[]).some((l) => l.starts_on <= d && d <= l.ends_on)) {
        state = "Leave";
        tone = "danger";
      } else if (holidays.has(d) || !isWorkingDay(d)) {
        state = "Off";
      } else if (d < today) {
        state = "Missing";
        tone = "danger";
      }
      strip.push({ label, hours: hrs, state, tone, today: d === today });
    }
    return { kind: "week", title: "This week's timesheets", link: { label: "Open Today", href: "/entry" }, days: strip };
  };

  const peopleToday = (): Panel => {
    const rows = scope
      .map((p) => {
        const pu = todayPunches.find((x) => x.user_id === p.id);
        let label = "Not in yet";
        let tone: Tone = "neutral";
        let rank = 3;
        if (onLeaveIds.has(p.id)) { label = "On leave"; tone = "warning"; rank = 2; }
        else if (pu) {
          const lt = settings && isLate(pu, settings);
          label = `${lt ? "Late" : pu.work_mode === "office" ? "Office" : "WFH"} · ${fmtTime(pu.check_in_at as string).replace(" AM", "").replace(" PM", "")}`;
          tone = lt ? "warning" : pu.work_mode === "office" ? "success" : "secondary";
          rank = lt ? 0 : 1;
        }
        return { name: first(p), label, tone, rank };
      })
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 7);
    return { kind: "people", title: "Who's where today", link: { label: "Attendance", href: "/attendance" }, rows, empty: "No team members yet" };
  };

  const byTeam = (): Panel => {
    const monthDays: string[] = [];
    for (let d = monthStart; d <= today; d = addDays(d, 1)) if (isWorkingDay(d) && !holidays.has(d)) monthDays.push(d);
    const rows = teams(people)
      .map((t) => {
        const ids = new Set(t.members.map((m) => m.id));
        const n = punches.filter((p) => ids.has(p.user_id) && p.work_date >= monthStart).length;
        return { label: t.name, pct: pct(n, t.members.length * monthDays.length) };
      })
      .sort((a, b) => b.pct - a.pct)
      .slice(0, 5)
      .map((r) => ({ label: r.label, pct: r.pct, text: `${r.pct}%` }));
    return { kind: "bars", title: "Attendance by team, this month", link: { label: "Reports", href: "/reports" }, rows, empty: "No teams yet" };
  };

  const lateList = (): Panel => ({
    kind: "people",
    title: "Late today",
    link: { label: "Attendance", href: "/attendance" },
    empty: "Nobody is late",
    rows: settings
      ? todayPunches
          .filter((p) => isLate(p, settings))
          .slice(0, 5)
          .map((p) => ({ name: nameOf.get(p.user_id) ?? "Someone", label: fmtTime(p.check_in_at as string), tone: "warning" as Tone }))
      : [],
  });

  const attentionPanel = (items: { text: string; href: string }[]): Panel => ({ kind: "list", title: "Needs your attention", rows: items, empty: "Nothing needs you right now" });
  const att: { text: string; href: string }[] = [];

  let kpis: Kpi[];
  const panels: Panel[] = [];

  if (level === "employee" || level === "intern") {
    kpis = [
      { label: "Hours this week", value: `${round1(weekHours)}h`, note: `of ${weekTarget}h`, progress: pct(weekHours, weekTarget), delta: delta(weekHours, lastWeekHours, "h", "vs last week"), href: "/entry" },
      level === "intern"
        ? { label: "Check-ins this month", value: String(myMonthPunches.length), note: "Days you checked in", href: "/checkin" }
        : { label: "Leave left", value: `${round1(leaveLeft)} days`, note: left.map((b) => `${cap(b.type)} ${round1(b.left)}`).join(" · ") || "No allowance set", href: "/leave" },
      { label: "Timesheets", value: missing ? `${missing} pending` : "All done", note: missing ? "Draft or sent back" : "Nothing waiting", tone: missing ? "warn" : "ok", href: "/entry" },
      { label: "On time this month", value: myMonthPunches.length ? `${pct(onTime, myMonthPunches.length)}%` : "–", note: `${onTime} of ${myMonthPunches.length} check-ins`, progress: pct(onTime, myMonthPunches.length), href: "/checkin" },
    ];
    if (missing) att.push({ text: `${plural(missing, "timesheet")} to submit or fix`, href: oldestPending ? `/entry?date=${oldestPending}` : "/entry" });
    if (!mine) att.push({ text: "You haven't checked in yet today", href: "/checkin" });
    panels.push(attentionPanel(att), weekStrip());
    if (level === "employee") {
      panels.push({
        kind: "bars", title: "Leave balance", link: { label: "Apply", href: "/leave" }, empty: "No leave allowance set yet",
        rows: left.map((b) => ({ label: cap(b.type), pct: pct(b.left, b.total), text: String(round1(b.left)) })),
      });
    } else {
      panels.push(checkedChart);
    }
    panels.push(comingUp(), level === "employee" ? checkedChart : {
      kind: "people", title: "Your manager", empty: "No manager set", rows: me.manager_id && nameOf.get(me.manager_id) ? [{ name: nameOf.get(me.manager_id) as string, label: "Approves your timesheets", tone: "neutral" }] : [],
    });
  } else if (level === "manager") {
    const present = presentIds.size;
    const approvals = dayApprovals + leaveForManager.length + regApprovals;
    const weekHrs = Math.round(scopePunches.filter((p) => p.work_date >= weekStart).reduce((s, p) => s + workedHours(p), 0));
    const lastWeekHrs = Math.round(scopePunches.filter((p) => p.work_date >= lastWeekStart && p.work_date < weekStart).reduce((s, p) => s + workedHours(p), 0));
    const notIn = scope.filter((p) => !presentIds.has(p.id) && !onLeaveIds.has(p.id));
    kpis = [
      { label: "Team present", value: `${present} / ${working}`, note: `${wfhToday} WFH · ${onLeave} on leave`, progress: pct(present, working), tag: late ? `${late} late` : undefined, delta: delta(present, presentLastWeek, "", "vs last week"), href: "/attendance" },
      { label: "Needs your approval", value: String(approvals), note: `${dayApprovals} timesheets · ${leaveForManager.length} leave · ${regApprovals} check-ins`, tone: approvals ? "warn" : "ok", href: "/team" },
      { label: "Team hours this week", value: `${weekHrs}h`, note: `of ${working * weekTarget}h`, progress: pct(weekHrs, working * weekTarget), delta: delta(weekHrs, lastWeekHrs, "h", "vs last week"), href: "/insights" },
      { label: "Not checked in", value: String(notIn.length), note: notIn.length ? notIn.slice(0, 3).map(first).join(", ") + (notIn.length > 3 ? "…" : "") : "Everyone is in or on leave", href: "/attendance" },
    ];
    for (const l of leaveForManager.slice(0, 2)) att.push({ text: `${nameOf.get(l.user_id) ?? "Someone"}'s leave, ${range(l.starts_on, l.ends_on)}`, href: "/leave" });
    for (const r of regWaiting.slice(0, 2)) att.push({ text: `${nameOf.get(r.user_id) ?? "Someone"}'s check-in correction, ${short(r.work_date)}`, href: "/checkin" });
    if (dayApprovals) att.push({ text: `${plural(dayApprovals, "timesheet")} waiting for your review`, href: "/team" });
    // Hours by project this week, from what my team logged.
    const { data: pj } = await supabase
      .from("days")
      .select("tasks(hours, project_other, projects(name))")
      .in("user_id", [...scopeIds])
      .gte("work_date", weekStart)
      .in("state", ["submitted", "approved"]);
    const byProject = new Map<string, number>();
    for (const d of (pj ?? []) as unknown as { tasks: { hours: number; project_other: string | null; projects: { name: string } | { name: string }[] | null }[] }[]) {
      for (const t of d.tasks) {
        const pr = Array.isArray(t.projects) ? t.projects[0] : t.projects;
        const name = pr?.name || t.project_other?.trim() || "No project";
        byProject.set(name, (byProject.get(name) ?? 0) + Number(t.hours));
      }
    }
    const top = [...byProject.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const topMax = Math.max(1, ...top.map((t) => t[1]));
    panels.push(
      attentionPanel(att),
      peopleToday(),
      checkedChart,
      comingUp(),
      { kind: "bars", title: "Hours by project, this week", link: { label: "Insights", href: "/insights" }, empty: "No hours logged yet", rows: top.map(([label, h]) => ({ label, pct: pct(h, topMax), text: `${round1(h)}h` })) },
    );
  } else if (level === "hr") {
    const present = presentIds.size;
    kpis = [
      { label: "Headcount", value: String(working), note: "Active people", href: "/people" },
      { label: "Present today", value: `${present} / ${working}`, note: `${wfhToday} WFH · ${onLeave} on leave`, progress: pct(present, working), tag: late ? `${late} late` : undefined, delta: delta(present, presentLastWeek, "", "vs last week"), href: "/attendance" },
      { label: "Leave waiting for HR", value: String(leaveForHr.length), note: "Auto-approves 3 days after the manager", tone: leaveForHr.length ? "warn" : "ok", href: "/leave" },
      { label: "Check-in corrections", value: String(regApprovals), note: "Waiting for a decision", tone: regApprovals ? "warn" : "ok", href: "/attendance" },
    ];
    if (leaveForHr.length) att.push({ text: `${plural(leaveForHr.length, "leave request")} waiting for HR`, href: "/leave" });
    if (regApprovals) att.push({ text: `${plural(regApprovals, "check-in correction")} to review`, href: "/attendance" });
    const leaving = people.filter((p) => p.last_working_day && p.last_working_day >= today && p.last_working_day <= addDays(today, 14));
    for (const p of leaving.slice(0, 2)) att.push({ text: `${first(p)}'s last working day is ${short(p.last_working_day as string)}`, href: "/people" });
    const monthAgo = addDays(today, -30);
    const joined = people.filter((p) => p.joined_on && p.joined_on >= monthAgo && p.joined_on <= today);
    const leaveRows = [
      ...leaveNow.map((l) => ({ name: nameOf.get(l.user_id) ?? "Someone", label: `Today`, tone: "warning" as Tone })),
      ...upcomingLeave.slice(0, 4).map((l) => ({ name: nameOf.get(l.user_id) ?? "Someone", label: range(l.starts_on, l.ends_on), tone: "warning" as Tone })),
    ].slice(0, 6);
    panels.push(
      attentionPanel(att),
      { kind: "people", title: "Leave today and next 2 weeks", link: { label: "Leave", href: "/leave" }, rows: leaveRows, empty: "Nobody is on leave" },
      byTeam(),
      {
        kind: "when", title: "Joiners and leavers", empty: "No joiners or leavers",
        rows: [
          ...joined.slice(0, 3).map((p) => ({ when: `Joined ${short(p.joined_on as string)}`, text: first(p), tone: "success" as Tone })),
          ...leaving.slice(0, 3).map((p) => ({ when: `Leaving ${short(p.last_working_day as string)}`, text: first(p), tone: "danger" as Tone })),
        ],
      },
      checkedChart,
    );
  } else if (level === "leadership") {
    const present = presentIds.size;
    const workingDays: string[] = [];
    for (let d = monthStart; d <= today; d = addDays(d, 1)) if (isWorkingDay(d) && !holidays.has(d)) workingDays.push(d);
    const monthPunches = scopePunches.filter((p) => p.work_date >= monthStart);
    const rate = pct(monthPunches.length, working * workingDays.length);
    const approvals = dayApprovals + leavePending.length + regApprovals;
    let projects: ProjectRowData[] = [];
    let util: UtilRow[] = [];
    try {
      const [pr, ut] = await Promise.all([
        supabase.rpc("billing_projects", { p_from: monthStart, p_to: today }),
        supabase.rpc("billing_utilisation", { p_from: monthStart, p_to: today }),
      ]);
      projects = ((pr.data ?? []) as Record<string, unknown>[]).map(toProject);
      util = ((ut.data ?? []) as Record<string, unknown>[]).map(toUtil);
    } catch {
      // Billing not set up yet: the cards below just show dashes.
    }
    const avail = util.reduce((s, u) => s + u.available, 0);
    const bill = util.reduce((s, u) => s + u.billable, 0);
    const utilPct = pct(bill, avail);
    const stale = leavePending.filter((l) => Date.parse(l.created_at) < Date.now() - 3 * 86400000).length;
    kpis = [
      { label: "Present today", value: `${present} / ${working}`, note: `${wfhToday} WFH · ${onLeave} on leave`, progress: pct(present, working), tag: late ? `${late} late` : undefined, delta: delta(present, presentLastWeek, "", "vs last week"), href: "/reports" },
      { label: "Attendance this month", value: `${rate}%`, note: `${monthPunches.length} check-ins`, progress: rate, href: "/reports" },
      { label: "Utilisation, month", value: util.length ? `${utilPct}%` : "–", note: util.length ? "Billable hours vs available" : "No billing data yet", progress: util.length ? utilPct : undefined, href: "/billing" },
      { label: "Approvals pending", value: String(approvals), note: `${dayApprovals} timesheets · ${leavePending.length} leave · ${regApprovals} check-ins`, tag: stale ? `${stale} over 3 days` : undefined, tone: approvals ? "warn" : "ok", href: "/team" },
    ];
    if (approvals) att.push({ text: `${plural(approvals, "approval")} pending across the company`, href: "/team" });
    const hot = projects.filter((p) => (budgetUsed(p) ?? 0) >= BUDGET_WARN && p.active).sort((a, b) => (budgetUsed(b) ?? 0) - (budgetUsed(a) ?? 0));
    for (const p of hot.slice(0, 2)) att.push({ text: `${p.project} has used ${Math.round(budgetUsed(p) ?? 0)}% of its hours budget`, href: "/billing" });
    if (late) att.push({ text: `${plural(late, "late check-in")} today`, href: "/attendance" });
    const budgeted = projects.filter((p) => p.budget_hours && p.active).sort((a, b) => (budgetUsed(b) ?? 0) - (budgetUsed(a) ?? 0)).slice(0, 4);
    panels.push(
      attentionPanel(att),
      { kind: "bars", title: "Budget vs actual, top projects", link: { label: "Billing", href: "/billing" }, empty: "No project budgets set yet", rows: budgeted.map((p) => ({ label: p.project, pct: Math.min(100, Math.round(budgetUsed(p) ?? 0)), text: `${Math.round(budgetUsed(p) ?? 0)}%`, warn: (budgetUsed(p) ?? 0) >= BUDGET_WARN })) },
      byTeam(),
      checkedChart,
      lateList(),
    );
  } else {
    // admin
    const present = presentIds.size;
    const approvals = dayApprovals + leavePending.length + regApprovals;
    kpis = [
      { label: "Active people", value: String(working), note: `Across ${teams(people).length} teams`, href: "/people" },
      { label: "Profile changes waiting", value: String(profileChanges), note: "Name and employee ID requests", tone: profileChanges ? "warn" : "ok", href: "/people" },
      { label: "Present today", value: `${present} / ${working}`, note: `${wfhToday} WFH · ${onLeave} on leave`, progress: pct(present, working), delta: delta(present, presentLastWeek, "", "vs last week"), href: "/attendance" },
      { label: "Approvals pending", value: String(approvals), note: `${dayApprovals} timesheets · ${leavePending.length} leave · ${regApprovals} check-ins`, tone: approvals ? "warn" : "ok", href: "/team" },
    ];
    if (profileChanges) att.push({ text: `${plural(profileChanges, "profile change request")} to review`, href: "/people" });
    const leaving = people.filter((p) => p.last_working_day && p.last_working_day >= today && p.last_working_day <= addDays(today, 14));
    for (const p of leaving.slice(0, 2)) att.push({ text: `${first(p)} leaves ${short(p.last_working_day as string)}: access ends after`, href: "/access" });
    if (approvals) att.push({ text: `${plural(approvals, "approval")} pending across the company`, href: "/team" });
    const count = (f: (p: Profile) => boolean) => people.filter(f).length;
    panels.push(
      attentionPanel(att),
      {
        kind: "when", title: "Access and roles", empty: "No people",
        rows: [
          { when: "Admin", text: plural(count((p) => p.is_admin), "person", "people"), tone: "neutral" },
          { when: "Leadership", text: plural(count((p) => p.role === "executive" && !p.is_admin), "person", "people"), tone: "neutral" },
          { when: "HR", text: plural(count((p) => p.is_hr && !p.is_admin), "person", "people"), tone: "neutral" },
          { when: "Managers", text: plural(count((p) => p.role === "manager" && !p.is_admin && !p.is_hr), "person", "people"), tone: "neutral" },
          { when: "Everyone else", text: plural(count((p) => p.role === "employee" && !p.is_admin && !p.is_hr), "person", "people"), tone: "neutral" },
        ],
      },
      byTeam(),
      checkedChart,
    );
  }
  if (att.length === 0) att.push({ text: "Nothing needs you right now", href: "/entry" });

  return { level, today, settings, mine, workedToday, lateBy, kpis, attention: att, panels };
}
