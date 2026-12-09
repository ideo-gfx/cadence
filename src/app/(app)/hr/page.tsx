import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Card, EmptyState, Eyebrow, cx } from "@/components/ui";
import { isMonth, loadAttendance, monthBounds, monthLabel, monthOf, shiftMonth } from "@/lib/attendance";
import { LEAVE_TYPES, formatDays, leaveTypeLabel, type LeaveType } from "@/lib/leave";
import { canManageLeave, createClient, getProfile, homeFor } from "@/lib/supabase/server";
import { tenureFor } from "@/lib/people";
import { DayQueue, type QueueDay } from "./day-queue";
import { addDays, formatDay, teamToday } from "@/lib/workday";

/** Days not submitted in a month before someone shows up as needing a nudge. */
const MISSING_FLAG = 3;
/** How far ahead "Away soon" looks. */
const AHEAD_DAYS = 14;

type Request = {
  id: string;
  user_id: string;
  leave_type: LeaveType;
  starts_on: string;
  ends_on: string;
  half_day: boolean;
  days: number;
  state: string;
  created_at: string;
  manager_approved_at?: string | null;
};
type Bal = { user_id: string; leave_type: LeaveType; allowance: number | null; used: number; pending: number };
type Alloc = { user_id: string; project_id: string | null; project: string; hours: number };
type AuditRow = { id: number; actor_id: string | null; person_id: string | null; action: string; detail: Record<string, unknown>; created_at: string };

const actionLabel: Record<string, string> = {
  leave_recorded: "recorded leave for",
  leave_approved: "approved leave for",
  leave_declined: "declined leave for",
  leave_cancelled: "cancelled leave for",
  leave_adjusted: "adjusted the balance of",
  person_updated: "updated the HR details of",
  person_deactivated: "switched off",
  carry_forward: "carried leave forward",
};

const shortDate = (d: string) => formatDay(d, { day: "numeric", month: "short" });

export default async function HrSummaryPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  if (!canManageLeave(profile)) redirect(homeFor[profile.role]);

  const { month: asked } = await searchParams;
  const today = teamToday();
  const thisMonth = monthOf(today);
  const month = isMonth(asked) && asked <= thisMonth ? asked : thisMonth;
  const { from, to } = monthBounds(month);

  const supabase = await createClient();
  const [attendance, { data: requestData }, { data: auditData }, { data: balData }, { data: allocData }, { data: queueData }] = await Promise.all([
    loadAttendance(supabase, profile, month, today),
    supabase
      .from("leave_requests")
      .select("id, user_id, leave_type, starts_on, ends_on, half_day, days, state, created_at, manager_approved_at")
      .in("state", ["pending", "approved"])
      .gte("ends_on", today < from ? today : from)
      .order("starts_on"),
    // From migration 0011; empty before it runs.
    supabase.from("hr_audit").select("*").order("created_at", { ascending: false }).limit(15),
    supabase.rpc("leave_balances", {}),
    // From migration 0013; empty before it runs.
    supabase.rpc("hr_project_hours", { p_from: from, p_to: to }),
    // From migration 0014; empty before it runs.
    supabase.rpc("hr_day_queue"),
  ]);

  if (!attendance.ready) {
    return (
      <AppShell title="HR summary">
        <EmptyState title="HR isn't switched on yet">
          Run supabase/migrations/0010_hr_access.sql once in the Supabase SQL Editor, then refresh this page.
        </EmptyState>
      </AppShell>
    );
  }

  const { data: peopleData } = await supabase.from("profiles").select("id, full_name, email");
  const names = new Map(((peopleData ?? []) as { id: string; full_name: string; email: string }[]).map((p) => [p.id, p.full_name || p.email]));
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? "Someone") : "Cadence");

  const rows = attendance.rows;
  const active = rows.filter((r) => r.person.active);
  const joiners = rows.filter((r) => r.person.joined_on && r.person.joined_on >= from && r.person.joined_on <= to);
  const leavers = rows.filter(
    (r) => r.person.last_working_day && r.person.last_working_day >= from && r.person.last_working_day <= addDays(to, 30),
  );
  const leaveByType = Object.fromEntries(
    LEAVE_TYPES.map((t) => [t, rows.reduce((s, r) => s + r.leave[t], 0)]),
  ) as Record<LeaveType, number>;
  const leaveTotal = rows.reduce((s, r) => s + r.leaveTotal, 0);
  const missing = rows.filter((r) => r.notSubmitted >= MISSING_FLAG).sort((a, b) => b.notSubmitted - a.notSubmitted);

  const requests = (requestData ?? []) as Request[];
  const pendingAll = requests.filter((r) => r.state === "pending");
  // Manager has approved: HR's turn. Auto-approves 3 days after the manager's approval.
  const waiting = pendingAll.filter((r) => r.manager_approved_at);
  const withManager = pendingAll.length - waiting.length;
  const balances = new Map<string, Map<LeaveType, Bal>>();
  for (const b of (balData ?? []) as Bal[]) {
    if (!balances.has(b.user_id)) balances.set(b.user_id, new Map());
    balances.get(b.user_id)!.set(b.leave_type, b);
  }
  const left = (id: string, t: LeaveType) => {
    const b = balances.get(id)?.get(t);
    if (!b || b.allowance === null) return null;
    return Number(b.allowance) - Number(b.used) - Number(b.pending);
  };
  const alloc = (allocData ?? []) as Alloc[];
  const byProject = new Map<string, { hours: number; people: Map<string, number> }>();
  for (const a of alloc) {
    const e = byProject.get(a.project) ?? { hours: 0, people: new Map() };
    e.hours += Number(a.hours);
    e.people.set(a.user_id, (e.people.get(a.user_id) ?? 0) + Number(a.hours));
    byProject.set(a.project, e);
  }
  const projects = [...byProject.entries()].sort((a, b) => b[1].hours - a[1].hours);
  const hoursLabel = (h: number) => `${Math.round(h * 10) / 10} h`;
  const autoIn = (iso: string) => Math.max(0, 3 - Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
  const queue: QueueDay[] = ((queueData ?? []) as { id: string; user_id: string; work_date: string; status: string; hours: number; manager_approved_at: string }[]).map((d) => ({
    id: d.id,
    person: nameOf(d.user_id),
    date: formatDay(d.work_date, { weekday: "short", day: "numeric", month: "short" }),
    detail: Number(d.hours) > 0 ? `${Math.round(Number(d.hours) * 10) / 10} h` : d.status.replace(/_/g, " "),
    autoIn: autoIn(d.manager_approved_at),
    own: d.user_id === profile.id,
  }));
  const horizon = addDays(today, AHEAD_DAYS);
  const away = requests.filter((r) => r.state === "approved" && r.ends_on >= today && r.starts_on <= horizon);
  const audit = (auditData ?? []) as AuditRow[];

  return (
    <AppShell title="HR summary" description={`${monthLabel(month)}: headcount, attendance and leave across the team.`}>
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Link href={`/hr?month=${shiftMonth(month, -1)}`} className="rounded-lg px-3 py-1.5 text-sm text-fg-secondary hover:bg-hover">
          ← {monthLabel(shiftMonth(month, -1))}
        </Link>
        {month < thisMonth && (
          <Link href={`/hr?month=${shiftMonth(month, 1)}`} className="rounded-lg px-3 py-1.5 text-sm text-fg-secondary hover:bg-hover">
            {monthLabel(shiftMonth(month, 1))} →
          </Link>
        )}
        <Link href={`/attendance?month=${month}`} className="ml-auto text-sm text-link hover:underline">
          Open the attendance register
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="People" value={String(active.length)} />
        <Stat label="Joined this month" value={String(joiners.length)} />
        <Stat label="Leave days taken" value={formatDays(leaveTotal)} />
        <Stat label={`${MISSING_FLAG}+ days not submitted`} value={String(missing.length)} warn={missing.length > 0} />
      </div>

      <section className="mt-12">
        <Eyebrow>Worksheets waiting for HR ({queue.length})</Eyebrow>
        <DayQueue days={queue} />
        <p className="mt-2 text-xs text-muted">The reporting manager has approved these. You see hours only, not task details.</p>
      </section>

      <section className="mt-12 grid gap-8 lg:grid-cols-2">
        <div>
          <Eyebrow>Leave waiting for HR ({waiting.length})</Eyebrow>
          <Card className="mt-3 overflow-hidden">
            {waiting.length === 0 ? (
              <p className="p-4 text-sm text-muted">Nothing waiting.</p>
            ) : (
              <ul className="divide-y divide-line-subtle">
                {waiting.map((r) => {
                  const auto = autoIn(r.manager_approved_at!);
                  return (
                    <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3">
                      <span className="text-sm font-medium text-fg">{nameOf(r.user_id)}</span>
                      <span className="text-sm text-fg-secondary">
                        {shortDate(r.starts_on)}
                        {r.ends_on !== r.starts_on && ` to ${shortDate(r.ends_on)}`}
                      </span>
                      <span className="text-xs text-muted">
                        {leaveTypeLabel[r.leave_type]}, {formatDays(Number(r.days))}
                      </span>
                      <span className={cx("ml-auto text-xs", auto === 0 ? "font-medium text-warning" : "text-muted")}>
                        {auto === 0 ? "auto-approves tonight" : `auto-approves in ${auto} day${auto === 1 ? "" : "s"}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          {waiting.length > 0 && (
            <p className="mt-2 text-xs text-muted">
              Your approval is final. Another {withManager} still with managers. Decide on the <Link href="/leave" className="text-link hover:underline">Leave</Link> screen.
            </p>
          )}
        </div>

        <div>
          <Eyebrow>Away in the next {AHEAD_DAYS} days ({away.length})</Eyebrow>
          <Card className="mt-3 overflow-hidden">
            {away.length === 0 ? (
              <p className="p-4 text-sm text-muted">Nobody has leave coming up.</p>
            ) : (
              <ul className="divide-y divide-line-subtle">
                {away.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3">
                    <span className="text-sm font-medium text-fg">{nameOf(r.user_id)}</span>
                    <span className="text-sm text-fg-secondary">
                      {shortDate(r.starts_on)}
                      {r.ends_on !== r.starts_on && ` to ${shortDate(r.ends_on)}`}
                      {r.half_day && " (half day)"}
                    </span>
                    <span className="text-xs text-muted">{leaveTypeLabel[r.leave_type]}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div>
          <Eyebrow>Leave taken in {monthLabel(month)}</Eyebrow>
          <Card className="mt-3 p-4">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {LEAVE_TYPES.map((t) => (
                <div key={t}>
                  <dt className="text-xs text-muted">{leaveTypeLabel[t]}</dt>
                  <dd className="mt-1 text-lg font-semibold text-fg">{formatDays(leaveByType[t])}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>

        <div>
          <Eyebrow>Not submitting ({missing.length})</Eyebrow>
          <Card className="mt-3 overflow-hidden">
            {missing.length === 0 ? (
              <p className="p-4 text-sm text-muted">Everyone has fewer than {MISSING_FLAG} days missing this month.</p>
            ) : (
              <ul className="divide-y divide-line-subtle">
                {missing.map((r) => (
                  <li key={r.person.id} className="flex items-baseline gap-3 px-4 py-3">
                    <Link href={`/attendance?month=${month}&person=${r.person.id}`} className="text-sm font-medium text-fg hover:underline">
                      {r.name}
                    </Link>
                    <span className="ml-auto text-sm text-warning">{r.notSubmitted} days</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div>
          <Eyebrow>Joiners and leavers</Eyebrow>
          <Card className="mt-3 overflow-hidden">
            {joiners.length + leavers.length === 0 ? (
              <p className="p-4 text-sm text-muted">Nobody joined or is leaving around {monthLabel(month)}.</p>
            ) : (
              <ul className="divide-y divide-line-subtle">
                {joiners.map((r) => (
                  <li key={`j-${r.person.id}`} className="flex items-baseline gap-3 px-4 py-3">
                    <span className="text-sm font-medium text-fg">{r.name}</span>
                    <span className="ml-auto text-xs text-muted">Joined {shortDate(r.person.joined_on!)}</span>
                  </li>
                ))}
                {leavers.map((r) => (
                  <li key={`l-${r.person.id}`} className="flex items-baseline gap-3 px-4 py-3">
                    <span className="text-sm font-medium text-fg">{r.name}</span>
                    <span className="ml-auto text-xs text-muted">Last day {shortDate(r.person.last_working_day!)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div>
          <Eyebrow>Recent HR changes</Eyebrow>
          <Card className="mt-3 overflow-hidden">
            {audit.length === 0 ? (
              <p className="p-4 text-sm text-muted">No HR changes yet.</p>
            ) : (
              <ul className="divide-y divide-line-subtle">
                {audit.map((a) => (
                  <li key={a.id} className="px-4 py-2.5 text-sm">
                    <span className="text-fg">
                      {nameOf(a.actor_id)} {actionLabel[a.action] ?? a.action}
                      {a.person_id && <strong className="font-medium"> {nameOf(a.person_id)}</strong>}
                    </span>
                    <span className="ml-2 text-xs text-muted">
                      {new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(a.created_at))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </section>

      <section className="mt-12">
        <Eyebrow>Employees and leave left ({active.length})</Eyebrow>
        <Card className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-line-subtle text-xs text-muted">
              <tr>
                <th className="p-3 pl-5 font-medium">Name</th>
                <th className="p-3 font-medium">ID</th>
                <th className="p-3 font-medium">Designation</th>
                <th className="p-3 font-medium">Reports to</th>
                <th className="p-3 font-medium">Casual</th>
                <th className="p-3 font-medium">Sick</th>
                <th className="p-3 pr-5 font-medium">Earned</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {active.map((r) => {
                const p = r.person;
                const time = tenureFor(p, today);
                return (
                  <tr key={p.id}>
                    <td className="p-3 pl-5">
                      <span className="font-medium text-fg">{r.name}</span>
                      {time && <span className="ml-1.5 text-fg-secondary">({time})</span>}
                    </td>
                    <td className="p-3 text-fg-secondary">{p.employee_code || "—"}</td>
                    <td className="p-3 text-fg-secondary">{p.designation || "—"}</td>
                    <td className="p-3 text-fg-secondary">{p.manager_id ? nameOf(p.manager_id) : "—"}</td>
                    {(["casual", "sick", "earned"] as LeaveType[]).map((t, i) => {
                      const l = left(p.id, t);
                      return (
                        <td key={t} className={cx("p-3", i === 2 && "pr-5")}>
                          {l === null ? <span className="text-muted">—</span> : formatDays(l)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
        <p className="mt-2 text-xs text-muted">Days left this leave year, after approved and waiting leave.</p>
      </section>

      <section className="mt-12">
        <Eyebrow>Project allocation, {monthLabel(month)}</Eyebrow>
        <Card className="mt-3 overflow-hidden">
          {projects.length === 0 ? (
            <p className="p-4 text-sm text-muted">
              No hours logged on projects this month yet. If this stays empty, run migration 0013 in Supabase.
            </p>
          ) : (
            <ul className="divide-y divide-line-subtle">
              {projects.map(([name, e]) => (
                <li key={name} className="px-4 py-3">
                  <div className="flex items-baseline gap-3">
                    <span className="text-sm font-medium text-fg">{name}</span>
                    <span className="ml-auto text-sm text-fg">{hoursLabel(e.hours)}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {[...e.people.entries()]
                      .sort((a, b) => b[1] - a[1])
                      .map(([id, h]) => `${nameOf(id)} ${hoursLabel(h)}`)
                      .join(", ")}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <p className="mt-2 text-xs text-muted">Hours logged on submitted and approved days. Task details stay private.</p>
      </section>

      <section className="mt-12 rounded-xl border border-dashed border-line-subtle p-4">
        <Eyebrow>Payroll</Eyebrow>
        <p className="mt-2 text-sm text-muted">Coming later. We&apos;ll set this up together when you&apos;re ready.</p>
      </section>
    </AppShell>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <Card className="p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className={cx("mt-1 text-xl font-semibold", warn ? "text-warning" : "text-fg")}>{value}</p>
    </Card>
  );
}
