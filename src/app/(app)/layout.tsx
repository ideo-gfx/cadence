import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppShell";
import { getProfile } from "@/lib/supabase/server";

// Signed-in screens share the side navigation. It stays on screen while you move
// between screens, and only the page below it reloads.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  // A temporary password from an admin has to be replaced before anything else.
  if (profile.must_change_password) redirect("/welcome");
  return (
    <div className="min-h-screen bg-page lg:pl-60">
      <AppHeader profile={profile} />
      {children}
    </div>
  );
}
