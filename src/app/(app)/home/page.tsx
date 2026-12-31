import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NEWYEAR_COOKIE, NEWYEAR_SEEN_COOKIE, newYearLive } from "@/lib/newyear";
import { NewYearIntro } from "@/components/NewYearIntro";
import { AppShell } from "@/components/AppShell";
import { loadHome, levelLabel, type HomeData } from "@/lib/home";
import { fullDayLeaveOn } from "@/lib/punches";
import { BgvProgress } from "@/components/BgvProgress";
import { loadJoining } from "@/lib/joining";
import type { Bgv } from "@/lib/vault";
import { createClient, getProfile } from "@/lib/supabase/server";
import { dayOffReason, formatDay, teamToday } from "@/lib/workday";
import { HomeView, NewYearBackdrop, NewYearLights } from "./view";

const firstName = (name: string | null, email: string) => (name || email).split(/[ @]/)[0];
const greeting = () => {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};
const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
};

export default async function HomePage() {
  const me = await getProfile();
  if (!me) redirect("/");
  const jar = await cookies();
  const newYear = newYearLive() && jar.get(NEWYEAR_COOKIE)?.value !== "off";
  const intro = newYear && !jar.get(NEWYEAR_SEEN_COOKIE);
  const supabase = await createClient();
  const today = teamToday();
  const h: HomeData = await loadHome(supabase, me, today);
  const s = h.settings;
  const { data: hol } = await supabase.from("holidays").select("name").eq("holiday_date", today).maybeSingle();
  const offToday = dayOffReason(today, hol?.name);
  // Background verification card: until a month after HR finishes.
  const [{ data: joining }, { data: bgvRow }] = await Promise.all([
    loadJoining(supabase, me.id),
    supabase.from("bgv_status").select("*").eq("user_id", me.id).maybeSingle(),
  ]);
  const bgv = bgvRow as Bgv | null;
  const showBgv = joining && !(joining.form.status === "submitted" && bgv?.status === "success" && Date.parse(today) - Date.parse(bgv.updated_at) > 30 * 86400000);
  const leave = await fullDayLeaveOn(supabase, me.id, today);
  const dateLabel = formatDay(today, { weekday: "long", day: "numeric", month: "long" });
  const hoursText = s ? `${clock(s.shift_start)} to ${clock(s.shift_end)}` : "10 AM to 7 PM";
  const lateAfter = s
    ? clock(
        `${String(Math.floor((Number(s.shift_start.slice(0, 2)) * 60 + Number(s.shift_start.slice(3, 5)) + s.grace_min) / 60)).padStart(2, "0")}:${String((Number(s.shift_start.slice(3, 5)) + s.grace_min) % 60).padStart(2, "0")}`,
      )
    : null;

  return (
    <AppShell
      title={`${newYear ? "Happy New Year" : greeting()}, ${firstName(me.full_name, me.email)}`}
      description={`${dateLabel} · Office hours ${hoursText} · ${levelLabel[h.level]}`}
    >
      {intro && <NewYearIntro />}
      <div className={newYear ? "ny relative" : undefined}>
      {/* The theme's glow sits behind everything on the page, including the verification card. */}
      {newYear && <NewYearBackdrop />}
      {newYear && <NewYearLights />}
      <div className="relative">
      {showBgv && <div className="mb-4"><BgvProgress data={joining} bgv={bgv} /></div>}
      <HomeView newYear={newYear} h={h} leave={leave} offToday={offToday} dateLabel={dateLabel} hoursText={hoursText} lateAfter={lateAfter} />
      </div>
      </div>
    </AppShell>
  );
}
