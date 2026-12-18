import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Card, Eyebrow, buttonClass } from "@/components/ui";
import { getProfile } from "@/lib/supabase/server";
import { TicketForm } from "./TicketForm";

const STEPS = [
  "You submit with proof",
  "The team picks it up, usually within a working day",
  "You get replies and the decision in the bell",
  "It's resolved, and you can reopen it within 7 days",
];

export default async function RaiseIssuePage() {
  const profile = await getProfile();
  if (!profile) redirect("/");
  return (
    <AppShell
      title="Raise an Issue"
      description="Something broken, unclear or unfair? Tell us and follow it here."
      actions={<Link href="/tickets/all" className={buttonClass({ variant: "secondary" })}>My tickets</Link>}
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card className="p-5"><TicketForm userId={profile.id} /></Card>
        <div className="grid content-start gap-4">
          <Card className="p-5">
            <Eyebrow>How it works</Eyebrow>
            <ol className="mt-3 space-y-3 border-l-2 border-line-subtle pl-4 text-sm text-fg-secondary">
              {STEPS.map((s) => <li key={s} className="relative before:absolute before:-left-[22px] before:top-2 before:size-2 before:rounded-full before:bg-primary">{s}</li>)}
            </ol>
          </Card>
          <Card className="p-5 text-sm text-fg-secondary">
            Payroll and Leave tickets go to HR and admin. App problems, access and suggestions go to admin and the Cadence builder.
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
