import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppShell";
import { NAV_COOKIE } from "@/components/navCookie";
import { NEWYEAR_COOKIE, newYearLive } from "@/lib/newyear";
import { LockGuard } from "@/components/LockGuard";
import { UsageTracker } from "@/components/UsageTracker";
import { Bell } from "@/components/notifications/Bell";
import { isUnlocked } from "@/lib/cpin";
import { createClient, getProfile } from "@/lib/supabase/server";

// Signed-in screens share the side navigation. It stays on screen while you move
// between screens, and only the page below it reloads.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  // A temporary password from an admin has to be replaced before anything else.
  if (profile.must_change_password) redirect("/welcome");
  // Everyone opens the app with their CPIN (created on first visit).
  if (!(await isUnlocked(profile.id))) redirect("/cpin");
  // Remembered from the last visit, so the page doesn't jump when it loads.
  const collapsed = (await cookies()).get(NAV_COOKIE)?.value === "collapsed";
  // "My checklist" shows in the menu only while someone has an onboarding or offboarding list.
  const { count: listCount } = await (await createClient()).from("checklists").select("id", { count: "exact", head: true }).eq("user_id", profile.id);
  return (
    <div
      id="app-frame"
      data-nav={collapsed ? "collapsed" : "expanded"}
      className="group/frame min-h-screen bg-page transition-[padding] duration-200 lg:pl-60 lg:data-[nav=collapsed]:pl-16"
    >
      <AppHeader profile={profile} collapsed={collapsed} newYear={newYearLive() ? ((await cookies()).get(NEWYEAR_COOKIE)?.value === "off" ? "off" : "on") : undefined} hasChecklist={(listCount ?? 0) > 0} />
      {/* One bell: pinned inside the top bar on phones, in the page's top right on wide screens. */}
      <div className="lg:flex lg:justify-end lg:px-10 lg:pt-4">
        <div className="fixed right-4 top-[10px] z-[25] sm:right-6 lg:static">
          <Bell />
        </div>
      </div>
      <LockGuard />
      <UsageTracker />
      {children}
    </div>
  );
}
