import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Card, EmptyState, Eyebrow, cx } from "@/components/ui";
import {
  LEAVE_TYPES,
  dateRange,
  adjustmentKindLabel,
  formatDays,
  isMissingSetup,
  leaveTypeLabel,
  leaveYearLabel,
  leaveYearOf,
  leaveYearStarts,
  type AdjustmentKind,
  type LeaveState,
  type LeaveType,
} from "@/lib/leave";
import { directory } from "@/lib/directory";
import { canManageLeave, canReviewDays, createClient, getProfile, type Profile } from "@/lib/supabase/server";
import { addDays, formatDay, teamToday } from "@/lib/workday";
import {
  CarryForwardButton,
  HolidayForm,
  HrAdjustForm,
  HrLeaveRow,
  HrRecordLeaveForm,
  MyLeaveRow,
  PolicyForm,
  PolicyMailButton,
  RemoveHolidayButton,
  RequestLeaveForm,
  ReviewLeaveRow,
  type LeaveRow,
} from "./forms";

type RequestRow = {
  id: string;
  user_id: string;
  leave_type: LeaveType;
  starts_on: string;
  ends_on: string;
  half_day: boolean;
  days: number;
  reason: string;
  state: LeaveState;
  review_note: string;
  /** From migration 0012: when the manager approved and HR was asked. */
  manager_approved_at?: string | null;
};
type Balance = {
  leave_type: LeaveType;
  allowance: number | null;
  used: number;
  pending: number;
  /** From migration 0011: days added or taken away by HR this leave year. */
  adjusted?: number;
};
type Adjustment = {
  id: string;
  user_id: string;
  leave_type: LeaveType;
  days: number;
  kind: AdjustmentKind;
  reason: string;
  created_at: string;
};
type PersonBalance = Balance & { user_id: string };

const trimDays = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** How far ahead "Who's away" looks. */
const AHEAD_DAYS = 30;

export default async function LeavePage() {
  const profile = await getProfile();
  if (!profile) redirect("/");

  const today = teamToday();
  // Leave years run January to December (migration 0047).
  const year = leaveYearOf(today);
  const yearStart = leaveYearStarts(year);
  // In the last month of a leave year, next year's balances show too, so people can plan ahead.
  const nextYear = leaveYearOf(addDays(today, 31)) > year ? year + 1 : null;
  // What HR carries over into next year shows to people from 31 December.
  const carryOverOn = `${year}-12-31`;
  const calendarYear = Number(today.slice(0, 4));
  const logsDays = profile.role !== "executive";
  const reviewer = canReviewDays(profile);
  const seesTeam = reviewer || profile.role !== "employee" || profile.is_admin || profile.is_hr;
  // HR and admins keep the allowances and holidays, and see everyone's leave.
  const managesLeave = canManageLeave(profile);

  const supabase = await createClient();
  const [
    { data: balanceData },
    { data: requestData, error: requestError },
    { data: peopleData },
    { data: holidayData },
    { data: policyData },
    { data: everyoneData },
    { data: adjustmentData },
    { data: nextBalanceData },
    { data: nextEveryoneData },
  ] = await Promise.all([
      logsDays ? supabase.rpc("leave_balance", { p_year: year }) : Promise.resolve({ data: [] }),
      // Row-level security returns my requests plus those I may see.
      supabase
        .from("leave_requests")
        .select("id, user_id, leave_type, starts_on, ends_on, half_day, days, reason, state, review_note, manager_approved_at")
        .gte("ends_on", addDays(yearStart, -31))
        .order("starts_on", { ascending: false }),
      supabase.from("profiles").select("*"),
      supabase.from("holidays").select("holiday_date, name").gte("holiday_date", `${calendarYear}-01-01`).order("holiday_date"),
      managesLeave ? supabase.from("leave_policy").select("*") : Promise.resolve({ data: [] }),
      // Everyone's balances come from migration 0010; before it runs this returns nothing.
      managesLeave ? supabase.rpc("leave_balances", { p_year: year }) : Promise.resolve({ data: [] }),
      // Adjustments come from migration 0011; before it runs this returns nothing.
      managesLeave
        ? supabase
            .from("leave_adjustments")
            .select("id, user_id, leave_type, days, kind, reason, created_at")
            .gte("leave_year", year - 1)
            .order("created_at", { ascending: false })
            .limit(30)
        : Promise.resolve({ data: [] }),
      logsDays && nextYear ? supabase.rpc("leave_balance", { p_year: nextYear }) : Promise.resolve({ data: [] }),
      managesLeave && nextYear ? supabase.rpc("leave_balances", { p_year: nextYear }) : Promise.resolve({ data: [] }),
    ]);

  // The leave tables come from migration 0008. Until it's run, say so plainly.
  if (requestError && isMissingSetup(requestError)) {
    return (
      <AppShell title="Leave" description="Request time off and see what you have left this year.">
        <EmptyState title="Leave isn't switched on yet">
          {profile.is_admin
            ? "Run supabase/migrations/0008_leave.sql once in the Supabase SQL Editor, then refresh this page."
            : "An admin needs to finish a one-time setup. Ask them to switch on leave in Cadence."}
        </EmptyState>
      </AppShell>
    );
  }

  const balances = (balanceData ?? []) as Balance[];
  const requests = (requestData ?? []) as RequestRow[];
  const people = (peopleData ?? []) as Profile[];
  const byId = new Map(people.map((p) => [p.id, p]));
  // Names only, including managers this person can't otherwise read.
  const names = new Map((await directory()).map((p) => [p.id, p.full_name || p.email]));
  const nameOf = (id: string) => {
    return names.get(id) ?? "Someone";
  };
  const canApprove = (userId: string) => {
    const p = byId.get(userId);
    return !!p?.manager_id && userId !== profile.id && (p.manager_id === profile.id || profile.backup_for.includes(p.manager_id));
  };

  const toRow = (r: RequestRow, withPerson: boolean): LeaveRow => {
    const p = byId.get(r.user_id);
    return {
      id: r.id,
      person: withPerson ? nameOf(r.user_id) : undefined,
      subtitle:
        withPerson && p?.manager_id && p.manager_id !== profile.id ? `Reports to ${nameOf(p.manager_id)}` : undefined,
      type: r.leave_type,
      startsOn: r.starts_on,
      endsOn: r.ends_on,
      halfDay: r.half_day,
      days: Number(r.days),
      reason: r.reason,
      state: r.state,
      withHr: r.state === "pending" && !!r.manager_approved_at,
      reviewNote: r.review_note,
      canCancel: r.user_id === profile.id && (r.state === "pending" || (r.state === "approved" && r.starts_on > today)),
    };
  };

  const mine = requests.filter((r) => r.user_id === profile.id).map((r) => toRow(r, false));
  const waiting = requests
    .filter((r) => r.state === "pending" && !r.manager_approved_at && canApprove(r.user_id))
    .sort((a, b) => a.starts_on.localeCompare(b.starts_on))
    .map((r) => toRow(r, true));
  const horizon = addDays(today, AHEAD_DAYS);
  const away = requests
    .filter((r) => r.user_id !== profile.id && r.state === "approved" && r.ends_on >= today && r.starts_on <= horizon)
    .sort((a, b) => a.starts_on.localeCompare(b.starts_on))
    .map((r) => toRow(r, true));
  const policy = Object.fromEntries(
    ((policyData ?? []) as { leave_type: LeaveType; days_per_year: number | null }[]).map((p) => [
      p.leave_type,
      p.days_per_year === null ? null : Number(p.days_per_year),
    ]),
  ) as Record<LeaveType, number | null>;
  const holidays = (holidayData ?? []) as { holiday_date: string; name: string }[];
  // HR tools need migration 0011, which adds the carry-forward cap to the policy.
  const hrReady = managesLeave && (policyData ?? []).some((p) => "carry_forward_max" in p);
  const caps = hrReady
    ? (Object.fromEntries(
        ((policyData ?? []) as { leave_type: LeaveType; carry_forward_max: number | null }[]).map((p) => [
          p.leave_type,
          p.carry_forward_max === null ? null : Number(p.carry_forward_max),
        ]),
      ) as Record<LeaveType, number | null>)
    : undefined;
  const adjustments = (adjustmentData ?? []) as Adjustment[];
  const personOptions = people
    .filter((p) => p.active && p.role !== "executive")
    .sort((a, b) => (a.full_name || a.email).localeCompare(b.full_name || b.email))
    .map((p) => ({ id: p.id, name: p.full_name || p.email }));

  // Everyone's leave, for HR and admins: balances per person and this year's requests.
  const byPerson = (rows: PersonBalance[]) => {
    const map = new Map<string, Map<LeaveType, PersonBalance>>();
    for (const r of rows) {
      if (!map.has(r.user_id)) map.set(r.user_id, new Map());
      map.get(r.user_id)!.set(r.leave_type, r);
    }
    return map;
  };
  const years = [
    { year, mine: balances, everyone: byPerson((everyoneData ?? []) as PersonBalance[]) },
    ...(nextYear
      ? [{ year: nextYear, mine: (nextBalanceData ?? []) as Balance[], everyone: byPerson((nextEveryoneData ?? []) as PersonBalance[]) }]
      : []),
  ];
  const stateOrder: Record<LeaveState, number> = { pending: 0, approved: 1, declined: 2, cancelled: 3 };
  const allRequests = managesLeave
    ? requests
        .filter((r) => r.starts_on >= yearStart || r.ends_on >= today)
        .sort((a, b) => stateOrder[a.state] - stateOrder[b.state] || b.starts_on.localeCompare(a.starts_on))
    : [];

  return (
    <AppShell
      title="Leave"
      description={logsDays ? "Request time off and see what you have left this year." : "Who's away, and requests across the team."}
    >
      {logsDays && (
        <>
          {years.map((y, i) => (
            <section key={y.year} className={i ? "mt-8" : undefined}>
              <Eyebrow>Your balance, {leaveYearLabel(y.year)}</Eyebrow>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {y.mine.map((b) => {
                  const adjusted = y.year > year && today < carryOverOn ? 0 : Number(b.adjusted ?? 0);
                  const allowance = b.allowance === null ? null : Number(b.allowance) - Number(b.adjusted ?? 0) + adjusted;
                  const left = allowance === null ? null : allowance - Number(b.used) - Number(b.pending);
                  return (
                    <Card key={b.leave_type} className="p-4">
                      <p className="text-xs text-muted">{leaveTypeLabel[b.leave_type]}</p>
                      <p className={cx("mt-1 text-xl font-semibold", left !== null && left <= 0 ? "text-warning" : "text-fg")}>
                        {left === null ? "No limit" : formatDays(left)}
                      </p>
                      <p className="mt-1 text-xs text-fg-secondary">
                        {formatDays(Number(b.used))} taken
                        {Number(b.pending) > 0 && `, ${formatDays(Number(b.pending))} waiting`}
                        {allowance !== null && ` of ${allowance}`}
                        {adjusted !== 0 && ` (incl. ${adjusted > 0 ? "+" : ""}${adjusted} from HR)`}
                      </p>
                    </Card>
                  );
                })}
              </div>
              {y.year > year && today < carryOverOn && (
                <p className="mt-3 text-sm text-fg-secondary">
                  Leave balances are still being audited, as Cadence was introduced at the year-end. Final balances,
                  including any leave carried over from {year}, show here by 31 December.
                </p>
              )}
            </section>
          ))}

          <section className="mt-12">
            <Eyebrow>Request leave</Eyebrow>
            <Card className="mt-3 p-5">
              <p className="mb-4 text-sm text-fg-secondary">
                Weekends and company holidays aren&apos;t counted.{" "}
                {profile.manager_id
                  ? `${nameOf(profile.manager_id)} approves it.`
                  : "You report to nobody, so HR approves it."}{" "}
                Approved leave fills in your days automatically.
              </p>
              <RequestLeaveForm today={today} />
            </Card>
          </section>
        </>
      )}

      {reviewer && (
        <section className="mt-12">
          <Eyebrow>Waiting for you ({waiting.length})</Eyebrow>
          {waiting.length === 0 ? (
            <p className="mt-3 text-sm text-muted">No leave requests waiting for your approval.</p>
          ) : (
            <Card className="mt-3 overflow-hidden">
              <ul className="divide-y divide-line-subtle">
                {waiting.map((r) => (
                  <li key={r.id} className="p-4">
                    <ReviewLeaveRow row={r} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      )}

      {seesTeam && (
        <section className="mt-12">
          <Eyebrow>Who&apos;s away in the next {AHEAD_DAYS} days</Eyebrow>
          {away.length === 0 ? (
            <p className="mt-3 text-sm text-muted">Nobody on your team has approved leave coming up.</p>
          ) : (
            <Card className="mt-3 overflow-hidden">
              <ul className="divide-y divide-line-subtle">
                {away.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3">
                    <span className="text-sm font-medium text-fg">{r.person}</span>
                    <span className="text-sm text-fg-secondary">{dateRange(r)}</span>
                    <span className="text-xs text-muted">
                      {leaveTypeLabel[r.type]}, {formatDays(r.days)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      )}

      {logsDays && (
        <section className="mt-12">
          <Eyebrow>Your requests</Eyebrow>
          {mine.length === 0 ? (
            <div className="mt-3">
              <EmptyState title="No leave yet">Requests you make show up here.</EmptyState>
            </div>
          ) : (
            <Card className="mt-3 overflow-hidden">
              <ul className="divide-y divide-line-subtle">
                {mine.map((r) => (
                  <li key={r.id} className="p-4">
                    <MyLeaveRow row={r} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      )}

      {managesLeave &&
        years.filter((y) => y.everyone.size > 0).map((y) => (
        <section key={y.year} className="mt-12">
          <Eyebrow>Everyone&apos;s balance, {leaveYearLabel(y.year)}</Eyebrow>
          <Card className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead>
                <tr className="border-b border-line-subtle text-xs text-muted">
                  <th className="p-3 font-medium">Person</th>
                  {LEAVE_TYPES.map((t) => (
                    <th key={t} className="p-3 font-medium">
                      {leaveTypeLabel[t]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {[...y.everyone.keys()].sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map((id) => (
                  <tr key={id}>
                    <td className="p-3 text-fg">{nameOf(id)}</td>
                    {LEAVE_TYPES.map((t) => {
                      const b = y.everyone.get(id)?.get(t);
                      if (!b) return <td key={t} className="p-3 text-muted">–</td>;
                      const used = Number(b.used);
                      const pending = Number(b.pending);
                      const allowance = b.allowance === null ? null : Number(b.allowance);
                      const left = allowance === null ? null : allowance - used - pending;
                      return (
                        <td key={t} className="p-3 text-fg-secondary">
                          <span className={cx(left !== null && left <= 0 && "text-warning")}>
                            {left === null ? `${formatDays(used)} taken` : `${formatDays(left)} left`}
                          </span>
                          {(allowance !== null || pending > 0) && (
                            <span className="block text-xs text-muted">
                              {allowance !== null && `${trimDays(used)} of ${allowance} taken`}
                              {allowance !== null && pending > 0 && ", "}
                              {pending > 0 && `${trimDays(pending)} waiting`}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </section>
        ))}

      {hrReady && (
        <section className="mt-12">
          <Eyebrow>HR tools</Eyebrow>
          <Card className="mt-3 divide-y divide-line-subtle">
            <div className="p-5">
              <h3 className="text-sm font-semibold text-fg">Record leave for someone</h3>
              <p className="mb-4 mt-1 text-sm text-fg-secondary">
                For leave phoned in or taken before Cadence. It&apos;s approved straight away and fills in their days.
                Allowances aren&apos;t checked, so look at their balance first.
              </p>
              <HrRecordLeaveForm people={personOptions} today={today} />
            </div>
            <div className="p-5">
              <h3 className="text-sm font-semibold text-fg">Adjust a balance</h3>
              <p className="mb-4 mt-1 text-sm text-fg-secondary">
                Add an opening balance when someone starts on Cadence, correct a mistake, or take away encashed days.
              </p>
              <HrAdjustForm
                people={personOptions}
                years={[
                  { value: year, label: leaveYearLabel(year) },
                  ...(nextYear ? [{ value: nextYear, label: leaveYearLabel(nextYear) }] : []),
                  { value: year - 1, label: leaveYearLabel(year - 1) },
                ]}
              />
            </div>
            <div className="p-5">
              <h3 className="text-sm font-semibold text-fg">Leave policy mail</h3>
              <p className="mb-4 mt-1 text-sm text-fg-secondary">
                Tells everyone the leave policy has changed. It sends once, so upload the policy under Documents first.
              </p>
              <PolicyMailButton />
            </div>
            {/* HR enters 2027's opening balances by hand: Cadence only has leave from December 2026. */}
            {year >= 2028 && (
              <div className="p-5">
                <h3 className="text-sm font-semibold text-fg">Carry forward</h3>
                <p className="mb-4 mt-1 text-sm text-fg-secondary">
                  Moves unused leave from {leaveYearLabel(year - 1)} into {leaveYearLabel(year)}, up to each type&apos;s cap
                  below. Run it once the old year has closed in January; running it again updates the amounts.
                </p>
                <CarryForwardButton toYear={year} label={`Carry forward into ${leaveYearLabel(year)}`} />
              </div>
            )}
            {adjustments.length > 0 && (
              <div className="p-5">
                <h3 className="text-sm font-semibold text-fg">Recent balance changes</h3>
                <ul className="mt-3 space-y-1.5">
                  {adjustments.map((a) => (
                    <li key={a.id} className="flex flex-wrap gap-x-3 text-sm">
                      <span className="font-medium text-fg">{nameOf(a.user_id)}</span>
                      <span className="text-fg-secondary">
                        {Number(a.days) > 0 ? "+" : ""}
                        {Number(a.days)} {leaveTypeLabel[a.leave_type].toLowerCase()}
                      </span>
                      <span className="text-muted">
                        {adjustmentKindLabel[a.kind]}
                        {a.reason && `: ${a.reason}`}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        </section>
      )}

      {managesLeave && (
        <section className="mt-12">
          <Eyebrow>Everyone&apos;s requests ({allRequests.length})</Eyebrow>
          {allRequests.length === 0 ? (
            <p className="mt-3 text-sm text-muted">No leave requested this year yet.</p>
          ) : (
            <Card className="mt-3 overflow-hidden">
              <ul className="divide-y divide-line-subtle">
                {allRequests.map((r) => (
                  <li key={r.id} className="p-4">
                    <HrLeaveRow
                      row={toRow(r, true)}
                      canDecide={hrReady && r.state === "pending" && r.user_id !== profile.id}
                      canCancel={hrReady && (r.state === "pending" || r.state === "approved")}
                    />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      )}

      <section className="mt-12">
        <Eyebrow>Company holidays {year}</Eyebrow>
        <Card className="mt-3 overflow-hidden">
          {holidays.length === 0 ? (
            <p className="p-4 text-sm text-muted">
              {managesLeave ? "Add the holidays the team gets off." : "No holidays added yet."}
            </p>
          ) : (
            <ul className="divide-y divide-line-subtle">
              {holidays.map((h) => (
                <li key={h.holiday_date} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                  <span className="w-28 text-sm text-fg-secondary">
                    {formatDay(h.holiday_date, { weekday: "short", day: "numeric", month: "short" })}
                  </span>
                  <span className="text-sm text-fg">{h.name}</span>
                  {managesLeave && (
                    <span className="ml-auto">
                      <RemoveHolidayButton date={h.holiday_date} />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {managesLeave && (
            <div className="border-t border-line-subtle p-4">
              <HolidayForm />
            </div>
          )}
        </Card>
      </section>

      {managesLeave && (
        <section className="mt-12">
          <Eyebrow>Yearly allowances</Eyebrow>
          <Card className="mt-3 p-5">
            <p className="mb-4 text-sm text-fg-secondary">
              {hrReady
                ? "The same for everyone, for each leave year (January to December). People who join during a year get a share by the months left. Leave a box empty for no limit; leave a cap empty if that type doesn't carry forward."
                : "The same for everyone, from January to December. Leave a box empty for no limit."}
            </p>
            <PolicyForm policy={policy} caps={caps} />
          </Card>
        </section>
      )}
    </AppShell>
  );
}
