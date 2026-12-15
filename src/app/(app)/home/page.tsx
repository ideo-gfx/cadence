import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, Eyebrow } from "@/components/ui";
import { OFFICE_NAME, fmtTime, hm, isLate, modeLabel } from "@/lib/punches";
import { loadHome, levelLabel, type Kpi } from "@/lib/home";
import { createClient, getProfile } from "@/lib/supabase/server";
import { dayOffReason, formatDay, teamToday, WORKDAY_HOURS } from "@/lib/workday";
import { CheckInButton } from "../checkin/forms";

const firstName = (name: string | null, email: string) => (name || email).split(/[ @]/)[0];
const greeting = () => {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};
const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
};

function KpiCard({ k }: { k: Kpi }) {
  return (
    <Link href={k.href} className="block">
      <Card className="h-full p-4 transition-colors hover:border-line-interactive">
        <Eyebrow>{k.label}</Eyebrow>
        <p className="mt-2 text-2xl font-semibold tracking-tight text-fg">{k.value}</p>
        {k.progress != null && (
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-subtle">
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, k.progress)}%` }} />
          </div>
        )}
        <div className="mt-2 flex items-start justify-between gap-2 text-xs text-muted">
          <span>{k.note}</span>
          {k.tag && <Badge tone="warning">{k.tag}</Badge>}
          {!k.tag && k.tone === "ok" && <Badge tone="success">Clear</Badge>}
          {!k.tag && k.tone === "warn" && <Badge tone="warning">Action</Badge>}
        </div>
      </Card>
    </Link>
  );
}

export default async function HomePage() {
  const me = await getProfile();
  if (!me) redirect("/");
  const supabase = await createClient();
  const today = teamToday();
  const h = await loadHome(supabase, me, today);
  const s = h.settings;
  const { data: hol } = await supabase.from("holidays").select("name").eq("holiday_date", today).maybeSingle();
  const offToday = dayOffReason(today, hol?.name);
  const dateLabel = formatDay(today, { weekday: "long", day: "numeric", month: "long" });
  const mine = h.mine;
  const hours = Math.min(100, Math.round((h.workedToday / WORKDAY_HOURS) * 100));
  const max = Math.max(1, ...h.bars.map((b) => b.value));
  const hoursText = s ? `${clock(s.shift_start)} to ${clock(s.shift_end)}` : "10 AM to 6 PM";

  return (
    <AppShell
      title={`${greeting()}, ${firstName(me.full_name, me.email)}`}
      description={`${dateLabel} · Office hours ${hoursText} · ${levelLabel[h.level]}`}
    >
      <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
        <div className="space-y-4">
          {/* Check-in */}
          <Card className="flex flex-wrap items-center gap-6 p-5">
            <div
              className="grid size-32 shrink-0 place-items-center rounded-full"
              style={{ background: `conic-gradient(var(--color-primary) ${hours}%, var(--color-subtle) 0)` }}
            >
              <div className="grid size-[6.5rem] place-items-center rounded-full bg-surface text-center">
                <div>
                  <p className="text-xl font-semibold text-fg">{hm(h.workedToday)}</p>
                  <p className="text-xs text-muted">of {WORKDAY_HOURS}h today</p>
                </div>
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <Eyebrow>Check-in</Eyebrow>
              <p className="mt-1 text-xl font-semibold text-fg">
                {mine?.check_in_at ? (mine.check_out_at ? `Checked out ${fmtTime(mine.check_out_at)}` : `Checked in ${fmtTime(mine.check_in_at)}`) : "Not checked in yet"}
              </p>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
                {mine?.check_in_at ? (
                  <>
                    {s && isLate(mine, s) ? <Badge tone="warning">Late</Badge> : <Badge tone="success">On time</Badge>}
                    <Badge tone={mine.work_mode === "office" ? "success" : "secondary"}>
                      {mine.location_status === "ok" ? modeLabel[mine.work_mode] : "Location not shared"}
                    </Badge>
                    {mine.place ? <span>{mine.place}</span> : <span>{OFFICE_NAME}</span>}
                  </>
                ) : offToday ? (
                  <Badge tone="secondary">{offToday}</Badge>
                ) : (
                  <span>Office hours {hoursText}{s ? `, late after ${clock(`${String(Math.floor((Number(s.shift_start.slice(0, 2)) * 60 + Number(s.shift_start.slice(3, 5)) + s.grace_min) / 60)).padStart(2, "0")}:${String((Number(s.shift_start.slice(3, 5)) + s.grace_min) % 60).padStart(2, "0")}`)}` : ""}.</span>
                )}
              </p>
              <div className="mt-4">
                <CheckInButton checkedIn={!!mine?.check_in_at} checkedOut={!!mine?.check_out_at} offReason={offToday} dateLabel={dateLabel} />
              </div>
            </div>
          </Card>

          {/* Needs attention */}
          <Card className="p-5">
            <Eyebrow>Needs your attention</Eyebrow>
            <ul className="mt-2 divide-y divide-line-subtle">
              {h.attention.map((a) => (
                <li key={a.text}>
                  <Link href={a.href} className="flex items-center justify-between gap-3 py-3 text-sm text-fg hover:text-brand-fg">
                    <span className="flex items-center gap-2"><span className="size-2 rounded-full bg-primary" />{a.text}</span>
                    <span aria-hidden className="text-muted">→</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="grid content-start gap-4 sm:grid-cols-2">
          {h.kpis.map((k) => <KpiCard key={k.label} k={k} />)}
          <Card className="p-5 sm:col-span-2">
            <Eyebrow>{h.chartTitle}</Eyebrow>
            <div className="mt-4 flex h-44 items-end gap-3">
              {h.bars.map((b, i) => (
                <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5 text-xs text-muted">
                  <span className="text-fg">{b.value ? `${b.value}${h.chartUnit}` : ""}</span>
                  <div className={`w-full rounded-t-md ${b.value ? "bg-primary" : "bg-subtle"}`} style={{ height: `${b.value ? Math.max(6, (b.value / max) * 78) : 4}%` }} />
                  {b.label}
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
