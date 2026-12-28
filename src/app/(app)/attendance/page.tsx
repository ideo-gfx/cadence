import { Forward } from "@/components/Forward";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, Eyebrow, Icon, cx } from "@/components/ui";
import { isMonth, loadAttendance, monthLabel, monthOf, shiftMonth, type PersonMonth } from "@/lib/attendance";
import { LEAVE_TYPES, leaveTypeLabel } from "@/lib/leave";
import { canSeeAttendance, createClient, getProfile, homeFor, seesAllAttendance } from "@/lib/supabase/server";
import { addDays, dayStateLabel, dayStatusLabel, formatDay, formatHours, isWorkingDay, teamToday } from "@/lib/workday";

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; person?: string }>;
}) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  if (!canSeeAttendance(profile)) return <Forward to={homeFor[profile.role]} />;

  const { month: asked, person } = await searchParams;
  const today = teamToday();
  const thisMonth = monthOf(today);
  const month = isMonth(asked) && asked <= thisMonth ? asked : thisMonth;
  const supabase = await createClient();
  const a = await loadAttendance(supabase, profile, month, today);
  const everyone = seesAllAttendance(profile);

  if (!a.ready) {
    return (
      <AppShell title="Attendance">
        <EmptyState title="Attendance isn't switched on yet">
          Run supabase/migrations/0010_hr_access.sql once in the Supabase SQL Editor, then refresh this page.
        </EmptyState>
      </AppShell>
    );
  }

  const link = (m: string, p?: string) => `/attendance?month=${m}${p ? `&person=${p}` : ""}`;
  const selected = person ? a.rows.find((r) => r.person.id === person) : undefined;
  const totals = a.rows.reduce(
    (t, r) => ({
      worked: t.worked + r.worked,
      leave: t.leave + r.leaveTotal,
      missing: t.missing + r.notSubmitted,
      hours: t.hours + r.hours,
    }),
    { worked: 0, leave: 0, missing: 0, hours: 0 },
  );

  return (
    <AppShell
      title="Attendance"
      description={`${everyone ? "Everyone" : "Your team"}, ${monthLabel(month)}. Status and hours from approved and submitted days, and leave.`}
    >
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Link href={link(shiftMonth(month, -1), person)} className="rounded-lg px-3 py-1.5 text-sm text-fg-secondary hover:bg-hover">
          <Icon name="arrow-left" size={16} className="mr-1 inline align-[-3px]" />{monthLabel(shiftMonth(month, -1))}
        </Link>
        {month < thisMonth && (
          <Link href={link(shiftMonth(month, 1), person)} className="rounded-lg px-3 py-1.5 text-sm text-fg-secondary hover:bg-hover">
            {monthLabel(shiftMonth(month, 1))}<Icon name="arrow-right" size={16} className="ml-1 inline align-[-3px]" />
          </Link>
        )}
        <a
          href={`/attendance/export?month=${month}`}
          className="ml-auto rounded-lg border border-line-subtle px-3 py-1.5 text-sm font-medium text-fg hover:bg-hover"
        >
          Download CSV
        </a>
      </div>

      {selected ? (
        <PersonDetail row={selected} a={a} today={today} back={link(month)} />
      ) : a.rows.length === 0 ? (
        <EmptyState title="Nobody to show">There&apos;s nobody in {everyone ? "Cadence" : "your team"} for this month.</EmptyState>
      ) : (
        <>
          <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Days worked" value={num(totals.worked)} />
            <Stat label="Leave days" value={num(totals.leave)} />
            <Stat label="Days not submitted" value={num(totals.missing)} warn={totals.missing > 0} />
            <Stat label="Hours logged" value={formatHours(Math.round(totals.hours * 100) / 100)} />
          </div>
          <Eyebrow>Register</Eyebrow>
          <Card className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[56rem] text-left text-sm">
              <thead>
                <tr className="border-b border-line-subtle text-xs text-muted">
                  <th className="p-3 font-medium">Person</th>
                  <th className="p-3 font-medium">Working days</th>
                  <th className="p-3 font-medium">Worked</th>
                  <th className="p-3 font-medium">WFH</th>
                  {LEAVE_TYPES.map((t) => (
                    <th key={t} className="p-3 font-medium">
                      {leaveTypeLabel[t]}
                    </th>
                  ))}
                  <th className="p-3 font-medium">Not submitted</th>
                  <th className="p-3 font-medium">Waiting</th>
                  <th className="p-3 font-medium">Hours</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {a.rows.map((r) => (
                  <tr key={r.person.id} className={cx(!r.person.active && "opacity-60")}>
                    <td className="p-3">
                      <Link href={link(month, r.person.id)} className="font-medium text-fg hover:underline">
                        {r.name}
                      </Link>
                      {(r.person.employee_code || r.person.designation) && (
                        <span className="block text-xs text-muted">
                          {[r.person.employee_code, r.person.designation].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-fg-secondary">{r.workingDays}</td>
                    <td className="p-3 text-fg-secondary">{num(r.worked)}</td>
                    <td className="p-3 text-fg-secondary">{num(r.wfh)}</td>
                    {LEAVE_TYPES.map((t) => (
                      <td key={t} className="p-3 text-fg-secondary">
                        {r.leave[t] ? num(r.leave[t]) : "–"}
                      </td>
                    ))}
                    <td className={cx("p-3", r.notSubmitted ? "font-medium text-warning" : "text-fg-secondary")}>
                      {r.notSubmitted || "–"}
                    </td>
                    <td className="p-3 text-fg-secondary">{r.waiting || "–"}</td>
                    <td className="p-3 text-fg-secondary">{formatHours(Math.round(r.hours * 100) / 100)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <p className="mt-3 text-xs text-muted">
            Working days are weekdays minus company holidays, from someone&apos;s joining date to their last working day. A
            half day leave counts as half a day worked. Leave logged without a request shows under &ldquo;Other&rdquo; in
            the CSV.
          </p>
        </>
      )}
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

function PersonDetail({
  row,
  a,
  today,
  back,
}: {
  row: PersonMonth;
  a: Awaited<ReturnType<typeof loadAttendance>>;
  today: string;
  back: string;
}) {
  const byDate = new Map((a.daysByPerson.get(row.person.id) ?? []).map((d) => [d.work_date, d]));
  const dates: string[] = [];
  for (let d = a.from; d <= a.to && d <= today; d = addDays(d, 1)) dates.push(d);
  dates.reverse();
  const p = row.person;
  return (
    <section>
      <Link href={back} className="text-sm text-link hover:underline">
        <Icon name="arrow-left" size={16} className="mr-1 inline align-[-3px]" />Everyone
      </Link>
      <h2 className="mt-3 text-lg font-semibold text-fg">{row.name}</h2>
      <p className="text-sm text-fg-secondary">
        {[p.employee_code, p.designation, p.joined_on && `Joined ${formatDay(p.joined_on, { day: "numeric", month: "short", year: "numeric" })}`, p.last_working_day && `Last day ${formatDay(p.last_working_day, { day: "numeric", month: "short", year: "numeric" })}`]
          .filter(Boolean)
          .join(" · ") || p.email}
      </p>
      <p className="mt-2 text-sm text-fg-secondary">
        {num(row.worked)} of {row.workingDays} working days worked, {num(row.leaveTotal)} on leave,{" "}
        {row.notSubmitted} not submitted, {formatHours(Math.round(row.hours * 100) / 100)} logged.
      </p>
      <Card className="mt-4 overflow-hidden">
        <ul className="divide-y divide-line-subtle">
          {dates.map((date) => {
            const d = byDate.get(date);
            const holiday = a.holidays.get(date);
            const employed = (!p.joined_on || date >= p.joined_on) && (!p.last_working_day || date <= p.last_working_day);
            const offDay = !isWorkingDay(date) || !!holiday;
            const leaveType = d?.leave_request_id ? a.leaveTypeOf.get(d.leave_request_id) : undefined;
            const missing = employed && !offDay && date < today && (!d || ((d.state === "draft" || d.state === "returned") && d.status !== "full_day_leave"));
            return (
              <li key={date} className={cx("flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5", offDay && !d && "opacity-60")}>
                <span className="w-28 text-sm text-fg-secondary">{formatDay(date)}</span>
                {d ? (
                  <>
                    <span className="text-sm text-fg">
                      {dayStatusLabel[d.status]}
                      {leaveType && ` (${leaveTypeLabel[leaveType].toLowerCase()})`}
                    </span>
                    {d.hours > 0 && <span className="text-xs text-muted">{formatHours(d.hours)}</span>}
                    <Badge tone={d.state === "approved" ? "success" : d.state === "submitted" ? "secondary" : "neutral"} className="sm:ml-auto">
                      {dayStateLabel[d.state]}
                    </Badge>
                  </>
                ) : (
                  <span className="text-sm text-muted">
                    {!employed ? "Not employed" : holiday ? holiday : !isWorkingDay(date) ? "Weekend" : date === today ? "Not logged yet" : "Nothing logged"}
                  </span>
                )}
                {missing && <Badge className="sm:ml-auto">Not submitted</Badge>}
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}
