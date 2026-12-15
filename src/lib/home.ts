import type { SupabaseClient } from "@supabase/supabase-js";
import { leaveYearOf } from "@/lib/leave";
import { isLate, workedHours, type AttendanceSettings, type Punch } from "@/lib/punches";
import { seesAllAttendance, type Profile } from "@/lib/supabase/server";
import { treeBelow } from "@/lib/team";
import { addDays, isWorkingDay, WORKDAY_HOURS } from "@/lib/workday";

// Numbers for the Home page. Everything is read through the signed-in person's
// own access (RLS), so each level only ever sees what it is allowed to.

export type HomeLevel = "employee" | "manager" | "hr" | "leadership";

export type Kpi = { label: string; value: string; note: string; progress?: number; tone?: "ok" | "warn"; tag?: string; href: string };
export type Attention = { text: string; href: string };
export type Bar = { label: string; value: number };

export type HomeData = {
  level: HomeLevel;
  today: string;
  settings: AttendanceSettings | null;
  mine: Punch | null;
  workedToday: number;
  kpis: Kpi[];
  attention: Attention[];
  chartTitle: string;
  chartUnit: string;
  bars: Bar[];
};

/** The highest level a person holds decides which numbers lead the page. */
export function levelOf(p: Profile): HomeLevel {
  if (p.role === "executive" || p.is_admin) return "leadership";
  if (p.is_hr) return "hr";
  if (p.role === "manager" || p.backup_for.length > 0) return "manager";
  return "employee";
}

export const levelLabel: Record<HomeLevel, string> = {
  employee: "Your day and week",
  manager: "Your team",
  hr: "People and leave",
  leadership: "The whole company",
};

const mondayOf = (date: string) => {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((dow + 6) % 7));
};
const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export async function loadHome(supabase: SupabaseClient, me: Profile, today: string): Promise<HomeData> {
  const level = levelOf(me);
  const monthStart = `${today.slice(0, 7)}-01`;
  const weekStart = mondayOf(today);
  const weekBack = addDays(today, -6);
  const from = monthStart < weekBack ? monthStart : weekBack;

  const [settingsRes, punchRes, peopleRes, myDaysRes, holRes, leaveBalRes] = await Promise.all([
    supabase.from("attendance_settings").select("*").eq("id", 1).maybeSingle(),
    // Everyone's punches that I can read (RLS limits this to me, my team, or everyone).
    supabase.from("attendance_punches").select("*").gte("work_date", from).lte("work_date", today),
    supabase.from("profiles").select("*"),
    supabase.from("days").select("work_date, state, status, tasks(hours)").eq("user_id", me.id).gte("work_date", from),
    supabase.from("holidays").select("holiday_date").gte("holiday_date", monthStart).lte("holiday_date", today),
    supabase.rpc("leave_balance", { p_year: leaveYearOf(today) }),
  ]);
  const settings = (settingsRes.data as AttendanceSettings | null) ?? null;
  const punches = ((punchRes.data ?? []) as Punch[]).filter((p) => p.check_in_at);
  const people = ((peopleRes.data ?? []) as Profile[]).filter((p) => p.active !== false);
  const holidays = new Set(((holRes.data ?? []) as { holiday_date: string }[]).map((h) => h.holiday_date));
  const myDays = (myDaysRes.data ?? []) as { work_date: string; state: string; status: string; tasks: { hours: number }[] }[];
  const hoursOf = (d: { tasks: { hours: number }[] }) => d.tasks.reduce((s, t) => s + Number(t.hours), 0);

  const mine = punches.find((p) => p.user_id === me.id && p.work_date === today) ?? null;
  const workedToday = mine ? workedHours(mine) : 0;

  // Who each level looks at.
  const everyone = seesAllAttendance(me) || level === "leadership" || level === "hr";
  const scopeIds = everyone ? new Set(people.map((p) => p.id)) : treeBelow(me.id, people);
  if (level === "employee") scopeIds.clear();
  const scope = people.filter((p) => scopeIds.has(p.id));
  const scopePunches = punches.filter((p) => scopeIds.has(p.user_id));
  const todayPunches = scopePunches.filter((p) => p.work_date === today);
  const late = settings ? todayPunches.filter((p) => isLate(p, settings)).length : 0;
  const wfhToday = todayPunches.filter((p) => p.work_mode === "wfh").length;

  // Leave happening today for people in scope, plus requests waiting on me.
  const [leaveToday, leaveWaiting, daysWaiting, regsWaiting] = await Promise.all([
    level === "employee"
      ? Promise.resolve({ data: [] })
      : supabase.from("leave_requests").select("user_id").eq("state", "approved").lte("starts_on", today).gte("ends_on", today),
    level === "employee"
      ? Promise.resolve({ data: [] })
      : supabase.from("leave_requests").select("id, user_id, manager_approved_at").eq("state", "pending"),
    level === "employee"
      ? Promise.resolve({ data: [] })
      : supabase.from("days").select("user_id").eq("state", "submitted"),
    level === "employee"
      ? Promise.resolve({ data: [] })
      : supabase.from("attendance_regularisations").select("user_id").eq("state", "pending"),
  ]);
  const inScope = (r: { user_id: string }) => scopeIds.has(r.user_id);
  const onLeave = ((leaveToday.data ?? []) as { user_id: string }[]).filter(inScope).length;
  const leavePending = (leaveWaiting.data ?? []) as { user_id: string; manager_approved_at: string | null }[];
  const leaveForManager = leavePending.filter((l) => inScope(l) && !l.manager_approved_at).length;
  const leaveForHr = leavePending.filter((l) => inScope(l) && l.manager_approved_at).length;
  const dayApprovals = ((daysWaiting.data ?? []) as { user_id: string }[]).filter(inScope).length;
  const regApprovals = ((regsWaiting.data ?? []) as { user_id: string }[]).filter(inScope).length;
  const working = scope.length;

  // Week and month figures about me.
  const weekDays = myDays.filter((d) => d.work_date >= weekStart);
  const weekHours = weekDays.reduce((s, d) => s + hoursOf(d), 0);
  const weekTarget = WORKDAY_HOURS * 5;
  const missing = myDays.filter((d) => d.state === "draft" || d.state === "returned").length;
  const myMonthPunches = punches.filter((p) => p.user_id === me.id && p.work_date >= monthStart);
  const onTime = settings ? myMonthPunches.filter((p) => !isLate(p, settings)).length : myMonthPunches.length;
  const balances = ((leaveBalRes.data ?? []) as { leave_type: string; allowance: number | null; used: number; pending: number; adjusted?: number }[]);
  const left = balances
    .filter((b) => b.allowance != null)
    .map((b) => ({ type: b.leave_type, left: Math.max(0, Number(b.allowance) + Number(b.adjusted ?? 0) - Number(b.used) - Number(b.pending)) }));
  const leaveLeft = left.reduce((s, b) => s + b.left, 0);

  let kpis: Kpi[];
  const attention: Attention[] = [];

  if (level === "employee") {
    kpis = [
      { label: "Hours this week", value: `${Math.round(weekHours * 10) / 10}h`, note: `of ${weekTarget}h`, progress: pct(weekHours, weekTarget), href: "/entry" },
      { label: "Leave left", value: `${Math.round(leaveLeft * 10) / 10} days`, note: left.map((b) => `${b.type[0].toUpperCase()}${b.type.slice(1)} ${b.left}`).join(" · ") || "No allowance set", href: "/leave" },
      { label: "Timesheets", value: missing ? plural(missing, "pending", "pending") : "All done", note: missing ? "Draft or sent back" : "Nothing waiting", tone: missing ? "warn" : "ok", href: "/entry" },
      { label: "On time this month", value: myMonthPunches.length ? `${pct(onTime, myMonthPunches.length)}%` : "–", note: `${onTime} of ${myMonthPunches.length} check-ins`, progress: pct(onTime, myMonthPunches.length), href: "/checkin" },
    ];
    if (missing) attention.push({ text: `${plural(missing, "timesheet")} to submit`, href: "/entry" });
    if (!mine) attention.push({ text: "You haven't checked in yet today", href: "/checkin" });
  } else if (level === "manager") {
    const present = new Set(todayPunches.map((p) => p.user_id)).size;
    const approvals = dayApprovals + leaveForManager + regApprovals;
    const weekHrs = Math.round(scopePunches.filter((p) => p.work_date >= weekStart).reduce((s, p) => s + workedHours(p), 0));
    kpis = [
      { label: "Team present", value: `${present} / ${working}`, note: `${wfhToday} WFH · ${onLeave} on leave`, progress: pct(present, working), tag: late ? `${late} late` : undefined, href: "/attendance" },
      { label: "Needs your approval", value: String(approvals), note: `${dayApprovals} timesheets · ${leaveForManager} leave · ${regApprovals} check-ins`, tone: approvals ? "warn" : "ok", href: "/team" },
      { label: "Team hours this week", value: `${weekHrs}h`, note: `of ${working * weekTarget}h`, progress: pct(weekHrs, working * weekTarget), href: "/insights" },
      { label: "Not checked in", value: String(Math.max(0, working - present - onLeave)), note: "Excluding people on leave", href: "/attendance" },
    ];
    if (dayApprovals) attention.push({ text: `${plural(dayApprovals, "timesheet")} waiting for your review`, href: "/team" });
    if (leaveForManager) attention.push({ text: `${plural(leaveForManager, "leave request")} to decide`, href: "/leave" });
    if (regApprovals) attention.push({ text: `${plural(regApprovals, "check-in correction")} to review`, href: "/checkin" });
  } else if (level === "hr") {
    const present = new Set(todayPunches.map((p) => p.user_id)).size;
    kpis = [
      { label: "Headcount", value: String(working), note: "Active people", href: "/people" },
      { label: "Present today", value: `${present} / ${working}`, note: `${wfhToday} WFH · ${onLeave} on leave`, progress: pct(present, working), tag: late ? `${late} late` : undefined, href: "/attendance" },
      { label: "Leave waiting for HR", value: String(leaveForHr), note: "Auto-approves 3 days after the manager", tone: leaveForHr ? "warn" : "ok", href: "/leave" },
      { label: "Check-in corrections", value: String(regApprovals), note: "Waiting for a decision", tone: regApprovals ? "warn" : "ok", href: "/attendance" },
    ];
    if (leaveForHr) attention.push({ text: `${plural(leaveForHr, "leave request")} waiting for HR`, href: "/leave" });
    if (regApprovals) attention.push({ text: `${plural(regApprovals, "check-in correction")} to review`, href: "/attendance" });
  } else {
    const present = new Set(todayPunches.map((p) => p.user_id)).size;
    const workingDays: string[] = [];
    for (let d = monthStart; d <= today; d = addDays(d, 1)) if (isWorkingDay(d) && !holidays.has(d)) workingDays.push(d);
    const monthPunches = scopePunches.filter((p) => p.work_date >= monthStart);
    const rate = pct(monthPunches.length, working * workingDays.length);
    const approvals = dayApprovals + leavePending.filter(inScope).length + regApprovals;
    const monthHrs = Math.round(monthPunches.reduce((s, p) => s + workedHours(p), 0));
    kpis = [
      { label: "Present today", value: `${present} / ${working}`, note: `${wfhToday} WFH · ${onLeave} on leave`, progress: pct(present, working), tag: late ? `${late} late` : undefined, href: "/reports" },
      { label: "Attendance this month", value: `${rate}%`, note: `${monthPunches.length} check-ins`, progress: rate, href: "/reports" },
      { label: "Hours checked in, month", value: `${monthHrs.toLocaleString("en-IN")}h`, note: `${working} people`, href: "/insights" },
      { label: "Approvals pending", value: String(approvals), note: `${dayApprovals} timesheets · ${leavePending.filter(inScope).length} leave · ${regApprovals} check-ins`, tone: approvals ? "warn" : "ok", href: "/team" },
    ];
    if (approvals) attention.push({ text: `${plural(approvals, "approval")} pending across the company`, href: "/team" });
    if (late) attention.push({ text: `${late} late check-ins today`, href: "/attendance" });
  }
  if (attention.length === 0) attention.push({ text: "Nothing needs you right now", href: "/entry" });

  // Last seven days: my hours for employees, people checked in for everyone else.
  const bars: Bar[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDays(today, -i);
    const label = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)).slice(0, 3);
    const value =
      level === "employee"
        ? Math.round(myDays.filter((x) => x.work_date === d).reduce((s, x) => s + hoursOf(x), 0) * 10) / 10
        : new Set(scopePunches.filter((p) => p.work_date === d).map((p) => p.user_id)).size;
    bars.push({ label, value });
  }

  return {
    level, today, settings, mine, workedToday, kpis, attention,
    chartTitle: level === "employee" ? "Your hours, last 7 days" : "People checked in, last 7 days",
    chartUnit: level === "employee" ? "h" : "",
    bars,
  };
}
