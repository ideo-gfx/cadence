import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, Eyebrow } from "@/components/ui";
import {
  fmtTime, hm, isLate, kindLabel, modeLabel, workedHours,
  type AttendanceSettings, type Punch, type Regularisation,
} from "@/lib/punches";
import { createClient, getProfile } from "@/lib/supabase/server";
import { addDays, dayOffReason, formatDay, teamToday } from "@/lib/workday";
import { CancelRequest, CheckInButton, DecideButtons, OfficeForm, RegulariseForm } from "./forms";

const stateTone = { pending: "warning", approved: "success", declined: "danger", cancelled: "neutral" } as const;
const stateLabel = { pending: "Waiting", approved: "Approved", declined: "Sent back", cancelled: "Cancelled" } as const;
const shortTime = (t: string | null) => (t ? t.slice(0, 5) : "");

export default async function CheckInPage() {
  const me = await getProfile();
  if (!me) redirect("/");
  const supabase = await createClient();
  const today = teamToday();
  const from = addDays(today, -35);

  const [settingsRes, punchRes, regRes, holRes] = await Promise.all([
    supabase.from("attendance_settings").select("*").eq("id", 1).maybeSingle(),
    supabase.from("attendance_punches").select("*").eq("user_id", me.id).gte("work_date", from).order("work_date", { ascending: false }),
    supabase.from("attendance_regularisations").select("*").eq("user_id", me.id).order("created_at", { ascending: false }).limit(10),
    supabase.from("holidays").select("holiday_date, name").gte("holiday_date", from).lte("holiday_date", today),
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
  // Every punch, plus the week-off and holiday dates in between (no punch on those is normal).
  const byDate = new Map(punches.map((p) => [p.work_date, p]));
  const rows: { date: string; p?: Punch; off: boolean }[] = [];
  for (let d = today; d >= from; d = addDays(d, -1)) {
    const off = !!dayOffReason(d, holidays.get(d));
    const p = byDate.get(d);
    if (p || off) rows.push({ date: d, p, off });
  }
  const offToday = dayOffReason(today, holidays.get(today));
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
    >
      <Card className="mb-6 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Eyebrow>Today</Eyebrow>
            <p className="mt-1 text-2xl font-semibold text-fg">
              {mine?.check_in_at ? `Checked in ${fmtTime(mine.check_in_at)}` : "Not checked in yet"}
            </p>
            {mine?.check_in_at && (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
                <Badge tone={mine.work_mode === "office" ? "success" : mine.work_mode === "wfh" ? "secondary" : "warning"}>
                  {mine.location_status === "ok" ? modeLabel[mine.work_mode] : "Location not shared"}
                </Badge>
                {mine.distance_m != null && <span>{mine.distance_m} m from {s.office_name}</span>}
                {isLate(mine, s) && <Badge tone="warning">Late</Badge>}
                <span>Worked {hm(workedHours(mine))}{mine.check_out_at ? "" : " so far"}</span>
                {mine.check_out_at && <span>· out {fmtTime(mine.check_out_at)}</span>}
              </p>
            )}
            {offToday && !mine?.check_in_at && (
              <p className="mt-2"><Badge tone="secondary">{offToday}</Badge></p>
            )}
            {!mine?.check_in_at && (
              <p className="mt-2 text-sm text-muted">
                Your browser will ask to use your location. It&apos;s only used to mark Office or Work from home, and we keep the result, not your coordinates.
              </p>
            )}
          </div>
          <CheckInButton checkedIn={!!mine?.check_in_at} checkedOut={!!mine?.check_out_at} offReason={offToday} dateLabel={formatDay(today, { weekday: "long", day: "numeric", month: "long" })} />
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

      <section className="mb-8">
        <h2 className="mb-3 text-md font-semibold text-fg">Last 5 weeks</h2>
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr><th className="p-3 font-medium">Date</th><th className="p-3 font-medium">In</th><th className="p-3 font-medium">Out</th><th className="p-3 font-medium">Hours</th><th className="p-3 font-medium">Where</th><th className="p-3 font-medium">Flags</th></tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={6} className="p-3 text-muted">No check-ins yet.</td></tr>}
              {rows.map(({ date, p, off }) => !p ? (
                <tr key={date} className="border-t border-line-subtle text-muted">
                  <td className="p-3">{formatDay(date)}</td>
                  <td className="p-3" colSpan={4}>—</td>
                  <td className="p-3"><Badge>{holidays.has(date) ? `Holiday: ${holidays.get(date)}` : "Week off"}</Badge></td>
                </tr>
              ) : (
                <tr key={p.id} className="border-t border-line-subtle">
                  <td className="p-3">{formatDay(p.work_date)}</td>
                  <td className="p-3">{fmtTime(p.check_in_at)}</td>
                  <td className="p-3">{fmtTime(p.check_out_at)}</td>
                  <td className="p-3">{p.check_out_at ? hm(workedHours(p)) : "—"}</td>
                  <td className="p-3">{p.location_status === "ok" ? modeLabel[p.work_mode] : "Not shared"}</td>
                  <td className="space-x-1 p-3">
                    {off && <Badge tone="secondary">Worked on a day off</Badge>}
                    {isLate(p, s) && <Badge tone="warning">Late</Badge>}
                    {!p.check_out_at && p.work_date < today && <Badge tone="danger">Missing check-out</Badge>}
                    {p.regularised && <Badge>Regularised</Badge>}
                    {p.location_status !== "ok" && <Badge tone="warning">Location not shared</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      <section className="mb-8">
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
