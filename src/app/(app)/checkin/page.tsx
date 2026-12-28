import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, Eyebrow, buttonClass } from "@/components/ui";
import {
  OFFICE_NAME, fmtDistance, fmtTime, fullDayLeaveOn, hm, isLate, kindLabel, lateByMinutes, modeLabel, workedHours,
  type AttendanceSettings, type Punch, type Regularisation,
} from "@/lib/punches";
import { createClient, getProfile } from "@/lib/supabase/server";
import { addDays, dayOffReason, formatDay, teamToday } from "@/lib/workday";
import { History, historyView, type LeaveSpan } from "./history";
import { CancelRequest, CheckInButton, MarkLocation, DecideButtons, OfficeForm, RegulariseForm } from "./forms";

const stateTone = { pending: "warning", approved: "success", declined: "danger", cancelled: "neutral" } as const;
const stateLabel = { pending: "Waiting", approved: "Approved", declined: "Sent back", cancelled: "Cancelled" } as const;
const shortTime = (t: string | null) => (t ? t.slice(0, 5) : "");


export default async function CheckInPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; page?: string; flagged?: string }>;
}) {
  const q = await searchParams;
  const me = await getProfile();
  if (!me) redirect("/");
  const supabase = await createClient();
  const today = teamToday();
  const from = addDays(today, -35);

  const [settingsRes, punchRes, regRes, holRes, leaveRes, rangeRegRes] = await Promise.all([
    supabase.from("attendance_settings").select("*").eq("id", 1).maybeSingle(),
    supabase.from("attendance_punches").select("*").eq("user_id", me.id).gte("work_date", from).order("work_date", { ascending: false }),
    supabase.from("attendance_regularisations").select("*").eq("user_id", me.id).order("created_at", { ascending: false }).limit(10),
    supabase.from("holidays").select("holiday_date, name").gte("holiday_date", from).lte("holiday_date", today),
    // Leave covering any day in the history window, so those days read "Leave" instead of "No check-in".
    supabase.from("leave_requests").select("starts_on, ends_on, half_day, leave_type, state").eq("user_id", me.id).in("state", ["pending", "approved"]).lte("starts_on", today).gte("ends_on", from),
    // Every regularisation request in the window, for the status shown against each day.
    supabase.from("attendance_regularisations").select("*").eq("user_id", me.id).gte("work_date", from),
  ]);
  const holidays = new Map(((holRes.data ?? []) as { holiday_date: string; name: string }[]).map((h) => [h.holiday_date, h.name]));

  if (settingsRes.error) {
    return (
      <AppShell title="Check-in">
        <EmptyState title="Check-in isn't switched on yet">
          Run supabase/migrations/0020_attendance.sql once in the Supabase SQL Editor, then refresh this page.
        </EmptyState>
      </AppShell>
    );
  }
  const s = settingsRes.data as AttendanceSettings;
  const punches = (punchRes.data ?? []) as Punch[];
  const regs = (regRes.data ?? []) as Regularisation[];
  const mine = punches.find((p) => p.work_date === today);
  const hist = historyView({
    today, from, q, punches, holidays, s,
    leaves: (leaveRes.data ?? []) as LeaveSpan[],
    regs: (rangeRegRes.data ?? []) as Regularisation[],
    joinedOn: me.joined_on,
    lastDay: me.last_working_day,
  });
  const offToday = dayOffReason(today, holidays.get(today));
  const leave = await fullDayLeaveOn(supabase, me.id, today);
  const onLeave = !!leave;
  const canSetOffice = me.is_admin || me.is_hr;

  // Requests waiting for me to decide. RLS already limits these to people I can see.
  const { data: waitingData } = await supabase
    .from("attendance_regularisations").select("*").eq("state", "pending").neq("user_id", me.id).order("created_at");
  const waiting = (waitingData ?? []) as Regularisation[];
  const decidable: Regularisation[] = [];
  const names = new Map<string, string>();
  if (waiting.length) {
    const { data: ppl } = await supabase.from("profiles").select("id, full_name, email, manager_id").in("id", waiting.map((w) => w.user_id));
    for (const p of ppl ?? []) names.set(p.id, p.full_name || p.email);
    for (const w of waiting) {
      const { data: ok } = await supabase.rpc("can_decide_regularisation", { person: w.user_id });
      if (ok) decidable.push(w);
    }
  }

  return (
    <AppShell
      title="Check-in"
      description={`${formatDay(today, { weekday: "long", day: "numeric", month: "long" })}. Shift ${shortTime(s.shift_start)} to ${shortTime(s.shift_end)} IST.`}
      actions={
        <a href="#regularise" className={buttonClass({ variant: "secondary" })}>
          Raise regularisation
        </a>
      }
    >
      <Card className="mb-6 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 basis-80">
            <Eyebrow>Today</Eyebrow>
            <p className="mt-1 text-2xl font-semibold text-fg">
              {mine?.check_in_at ? `Checked in ${fmtTime(mine.check_in_at)}` : leave ? "You are on leave today" : "Not checked in yet"}
            </p>
            {mine?.check_in_at && (
              <dl className="mt-4 grid grid-cols-2 gap-x-8 gap-y-3 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-xs text-muted">Mode</dt>
                  <dd className="mt-1">
                    {mine.location_status === "ok" ? (
                      <Badge tone={mine.work_mode === "office" ? "success" : mine.work_mode === "wfh" ? "secondary" : "warning"}>
                        {modeLabel[mine.work_mode]}
                      </Badge>
                    ) : (
                      <MarkLocation />
                    )}
                  </dd>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <dt className="text-xs text-muted">Location</dt>
                  <dd className="mt-1 text-fg">
                    {mine.check_out_at && <span className="block text-xs text-muted">Check-in</span>}
                    {mine.place ?? "Not recorded"}
                    {mine.distance_m != null && (
                      <span className="block text-xs text-muted">{fmtDistance(mine.distance_m)} from {OFFICE_NAME}</span>
                    )}
                    {mine.check_out_at && (
                      <span className="mt-2 block">
                        <span className="block text-xs text-muted">Check-out</span>
                        {mine.out_location_status === "ok"
                          ? mine.out_place ?? "Place not found"
                          : mine.out_location_status
                            ? "Location not shared"
                            : "Not recorded"}
                        {mine.out_location_status === "ok" && mine.out_distance_m != null && (
                          <span className="block text-xs text-muted">{fmtDistance(mine.out_distance_m)} from {OFFICE_NAME}</span>
                        )}
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Arrival</dt>
                  <dd className="mt-1">
                    {isLate(mine, s) ? (
                      <Badge tone="warning">Late by {hm(lateByMinutes(mine, s) / 60)}</Badge>
                    ) : (
                      <Badge tone="success">On time</Badge>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">{mine.check_out_at ? "Worked" : "Worked so far"}</dt>
                  <dd className="mt-1 text-fg">
                    {hm(workedHours(mine))}
                    {mine.on_break_since && !mine.check_out_at && <span className="block text-xs text-muted">On a break since {fmtTime(mine.on_break_since)}</span>}
                    {(mine.break_minutes ?? 0) > 0 && <span className="block text-xs text-muted">Breaks {hm((mine.break_minutes ?? 0) / 60)}</span>}
                    {mine.check_out_at && <span className="block text-xs text-muted">Out {fmtTime(mine.check_out_at)}</span>}
                  </dd>
                </div>
              </dl>
            )}
            {onLeave && !mine?.check_in_at && (
              <p className="mt-2"><Badge tone="secondary">On leave</Badge></p>
            )}
            {offToday && !onLeave && !mine?.check_in_at && (
              <p className="mt-2"><Badge tone="secondary">{offToday}</Badge></p>
            )}
            {!mine?.check_in_at && !onLeave && (
              <p className="mt-2 text-sm text-muted">
                Your browser will ask to use your location. It&apos;s only used to mark Office or Work from home, and we keep the result, not your coordinates.
              </p>
            )}
          </div>
          <CheckInButton checkedIn={!!mine?.check_in_at} checkedOut={!!mine?.check_out_at} offReason={offToday} leave={leave} punch={mine?.check_in_at ? { checkInAt: mine.check_in_at, breakMinutes: mine.break_minutes ?? 0, onBreakSince: mine.on_break_since ?? null } : undefined} dateLabel={formatDay(today, { weekday: "long", day: "numeric", month: "long" })} />
        </div>
      </Card>

      {decidable.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-md font-semibold text-fg">Waiting for you</h2>
          <div className="space-y-3">
            {decidable.map((r) => (
              <Card key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="text-sm">
                  <p className="font-medium text-fg">{names.get(r.user_id) ?? "Someone"} · {formatDay(r.work_date)}</p>
                  <p className="text-muted">
                    {kindLabel[r.kind]}
                    {r.req_in ? ` · in ${shortTime(r.req_in)}` : ""}{r.req_out ? ` · out ${shortTime(r.req_out)}` : ""}
                    {r.req_mode ? ` · ${modeLabel[r.req_mode]}` : ""} · &ldquo;{r.reason}&rdquo;
                  </p>
                </div>
                <DecideButtons id={r.id} />
              </Card>
            ))}
          </div>
        </section>
      )}

      <History {...hist} today={today} s={s} />

      <section id="regularise" className="mb-8">
        <h2 className="mb-1 text-md font-semibold text-fg">Request regularisation</h2>
        <p className="mb-4 text-sm text-muted">For a missed or wrong check-in or check-out. {me.manager_id ? "Your manager approves it." : "HR or an admin approves it."}</p>
        <RegulariseForm today={today} />
        {regs.length > 0 && (
          <div className="mt-6 space-y-2">
            {regs.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="w-24 text-fg">{formatDay(r.work_date)}</span>
                <Badge tone={stateTone[r.state]}>{stateLabel[r.state]}</Badge>
                <span className="text-muted">{kindLabel[r.kind]} · &ldquo;{r.reason}&rdquo;{r.decision_note ? ` · ${r.decision_note}` : ""}</span>
                {r.state === "pending" && <CancelRequest id={r.id} />}
              </div>
            ))}
          </div>
        )}
      </section>

      {canSetOffice && (
        <section className="mb-8">
          <h2 className="mb-1 text-md font-semibold text-fg">Office location</h2>
          <p className="mb-4 text-sm text-muted">People within the radius are marked Office; anyone farther is marked Work from home.</p>
          <OfficeForm s={s} />
        </section>
      )}
    </AppShell>
  );
}
