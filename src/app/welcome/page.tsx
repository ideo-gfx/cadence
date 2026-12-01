import { redirect } from "next/navigation";
import { Button, Card, Logo } from "@/components/ui";
import { getProfile, homeFor } from "@/lib/supabase/server";
import { SetPasswordForm } from "./form";

// First sign-in with a temporary password from an admin: choose your own
// before anything else. Everyone else is sent straight on.
export default async function WelcomePage() {
  const profile = await getProfile();
  if (!profile) redirect("/");
  if (!profile.must_change_password) redirect(homeFor[profile.role]);

  const firstName = (profile.full_name || "").split(" ")[0];
  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden bg-page px-4">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[image:var(--brand-glow)]" />
      <div className="relative w-full max-w-sm">
        <Logo className="text-2xl" />
        <h1 className="mt-8 text-2xl font-semibold leading-tight tracking-tight text-fg">
          Welcome{firstName ? `, ${firstName}` : ""}
        </h1>
        <p className="mt-1 text-sm text-fg-secondary">
          You signed in with a temporary password. Choose your own to start using Cadence.
        </p>
        <Card className="mt-6 p-5 shadow-meld-md">
          <SetPasswordForm />
        </Card>
        <form action="/auth/signout" method="post" className="mt-4 text-center">
          <Button variant="ghost" size="sm">
            Sign out
          </Button>
        </form>
      </div>
    </main>
  );
}
