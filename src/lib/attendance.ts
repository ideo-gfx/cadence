import type { SupabaseClient } from "@supabase/supabase-js";
import type { LeaveType } from "@/lib/leave";
import { seesAllAttendance, type Profile } from "@/lib/supabase/server";
import { treeBelow } from "@/lib/team";
import { addDays, isWorkingDay, type DayState, type DayStatus } from "@/lib/workday";

// The monthly attendance register: one row per person, built from their days
// (status and total hours only, never task text) and approved leave.

export type AttendanceDay = {
  user_id: string;
  work_date: string;
  status: DayStatus;
  state: DayState;
  hours: number;
  leave_request_id: string | null;
};

export type PersonMonth = {
  person: Profile;
  name: string;
  /** Working days they were employed for in the month (weekdays minus company holidays). */
  workingDays: number;
  /** Days worked, counting a half day leave as half. */
  worked: number;
  wfh: number;
  leave: Record<LeaveType | "other", number>;
  leaveTotal: number;
  /** Past working days with nothing submitted and no leave. */
  notSubmitted: number;
  /** Submitted, not approved yet. */
  waiting: number;
  hours: number;
};

export type Attendance = {
  month: string;
  from: string;
  to: string;
  rows: PersonMonth[];
  daysByPerson: Map<string, AttendanceDay[]>;
  holidays: Map<string, string>;
  leaveTypeOf: Map<string, LeaveType>;
  /** False until migration 0010 has run (HR, admins and leadership read through it). */
  ready: boolean;
};

/** "2026-12" for a YYYY-MM-DD date. */
export const monthOf = (date: string) => date.slice(0, 7);

export function monthBounds(month: string) {
  const from = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { from, to };
}

export function shiftMonth(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export const isMonth = (s: string | undefined): s is string => !!s && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

export function monthLabel(month: string) {
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
}

/** The dates in [from, to] this person was employed for. */
function employedRange(p: Profile, from: string, to: string) {
  const start = p.joined_on && p.joined_on > from ? p.joined_on : from;
  const end = p.last_working_day && p.last_working_day < to ? p.last_working_day : to;
  return { start, end };
}

export async function loadAttendance(
  supabase: SupabaseClient,
  viewer: Profile,
  month: string,
  today: string,
): Promise<Attendance> {
  const { from, to } = monthBounds(month);
  const everyone = seesAllAttendance(viewer);

  const [{ data: peopleData }, { data: holidayData }] = await Promise.all([
    supabase.from("profiles").select("*").neq("role", "executive").order("full_name"),
    supabase.from("holidays").select("holiday_date, name").gte("holiday_date", from).lte("holiday_date", to),
  ]);
  const visible = (peopleData ?? []) as Profile[];
  const tree = treeBelow(viewer.id, visible);
  // Active people, plus anyone who left during this month.
  const people = visible.filter(
    (p) =>
      (everyone || tree.has(p.id)) &&
      (p.active || (p.last_working_day && p.last_working_day >= from)) &&
      (!p.joined_on || p.joined_on <= to),
  );
  const ids = new Set(people.map((p) => p.id));

  let days: AttendanceDay[] = [];
  let ready = true;
  if (everyone) {
    const { data, error } = await supabase.rpc("hr_day_summary", { p_from: from, p_to: to });
    if (error) ready = false;
    days = ((data ?? []) as AttendanceDay[]).map((d) => ({ ...d, hours: Number(d.hours) }));
  } else {
    // Managers read their team's days directly; only the hours are used.
    const { data } = await supabase
      .from("days")
      .select("user_id, work_date, status, state, leave_request_id, tasks(hours)")
      .gte("work_date", from)
      .lte("work_date", to)
      .in("user_id", [...ids]);
    days = ((data ?? []) as (Omit<AttendanceDay, "hours"> & { tasks: { hours: number }[] })[]).map(
      ({ tasks, ...d }) => ({ ...d, hours: tasks.reduce((s, t) => s + Number(t.hours), 0) }),
    );
  }
  days = days.filter((d) => ids.has(d.user_id));

  const requestIds = [...new Set(days.map((d) => d.leave_request_id).filter((id): id is string => !!id))];
  const { data: requestData } = requestIds.length
    ? await supabase.from("leave_requests").select("id, leave_type").in("id", requestIds)
    : { data: [] };
  const leaveTypeOf = new Map(((requestData ?? []) as { id: string; leave_type: LeaveType }[]).map((r) => [r.id, r.leave_type]));

  const holidays = new Map(((holidayData ?? []) as { holiday_date: string; name: string }[]).map((h) => [h.holiday_date, h.name]));
  const daysByPerson = new Map<string, AttendanceDay[]>();
  for (const d of days) {
    if (!daysByPerson.has(d.user_id)) daysByPerson.set(d.user_id, []);
    daysByPerson.get(d.user_id)!.push(d);
  }

  const rows = people.map((p): PersonMonth => {
    const { start, end } = employedRange(p, from, to);
    const working: string[] = [];
    for (let d = start; d <= end; d = addDays(d, 1)) if (isWorkingDay(d) && !holidays.has(d)) working.push(d);
    const mine = (daysByPerson.get(p.id) ?? []).filter((d) => d.work_date >= start && d.work_date <= end);
    const row: PersonMonth = {
      person: p,
      name: p.full_name || p.email,
      workingDays: working.length,
      worked: 0,
      wfh: 0,
      leave: { casual: 0, sick: 0, earned: 0, unpaid: 0, other: 0 },
      leaveTotal: 0,
      notSubmitted: 0,
      waiting: 0,
      hours: 0,
    };
    const accounted = new Set<string>();
    for (const d of mine) {
      const done = d.state === "submitted" || d.state === "approved";
      const leaveDays = d.status === "full_day_leave" ? 1 : d.status === "half_day_leave" ? 0.5 : 0;
      if (leaveDays) {
        const type = (d.leave_request_id && leaveTypeOf.get(d.leave_request_id)) || "other";
        row.leave[type] += leaveDays;
        row.leaveTotal += leaveDays;
      }
      if (d.status === "full_day_leave") accounted.add(d.work_date);
      if (!done) continue;
      accounted.add(d.work_date);
      if (d.state === "submitted") row.waiting += 1;
      if (d.status === "working" || d.status === "wfh") row.worked += 1;
      if (d.status === "half_day_leave") row.worked += 0.5;
      if (d.status === "wfh") row.wfh += 1;
      row.hours += d.hours;
    }
    row.notSubmitted = working.filter((d) => d < today && !accounted.has(d)).length;
    return row;
  });

  return { month, from, to, rows, daysByPerson, holidays, leaveTypeOf, ready };
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function attendanceCsv(a: Attendance) {
  const header = [
    "Employee ID",
    "Name",
    "Email",
    "Designation",
    "Working days",
    "Days worked",
    "WFH days",
    "Casual leave",
    "Sick leave",
    "Earned leave",
    "Unpaid leave",
    "Other leave",
    "Total leave",
    "Not submitted",
    "Waiting approval",
    "Hours logged",
  ];
  const lines = a.rows.map((r) =>
    [
      r.person.employee_code ?? "",
      r.name,
      r.person.email,
      r.person.designation ?? "",
      r.workingDays,
      r.worked,
      r.wfh,
      r.leave.casual,
      r.leave.sick,
      r.leave.earned,
      r.leave.unpaid,
      r.leave.other,
      r.leaveTotal,
      r.notSubmitted,
      r.waiting,
      Math.round(r.hours * 100) / 100,
    ]
      .map(csvCell)
      .join(","),
  );
  return [header.join(","), ...lines].join("\n") + "\n";
}
