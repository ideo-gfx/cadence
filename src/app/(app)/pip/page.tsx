import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, Eyebrow } from "@/components/ui";
import { getProfile } from "@/lib/supabase/server";
import { StressedAtLaptop } from "./Illustration";

const STEPS = [
  ["Leadership decides", "Opens an evaluation round for the team."],
  ["Manager sets your PIP", "Adds goals, timelines and check-in dates."],
  ["Check-ins", "You and your manager review progress."],
  ["Review & feedback", "Final review; you see the outcome here."],
] as const;

const LOCKED = [
  ["My PIP plan", "Not set yet"],
  ["Goals & timelines", "Added by your manager"],
  ["Feedback & reviews", "Nothing yet"],
] as const;

export default async function PipPage() {
  const profile = await getProfile();
  if (!profile) redirect("/");
  // Not for admin or leadership.
  if (profile.is_admin || profile.role === "executive") redirect("/home");

  return (
    <AppShell title="Performance Improvement Plan (PIP) & Review" description="Your plan and review cycle">
      <div className="space-y-4">
        <Card className="flex flex-col items-center gap-4 bg-gradient-to-br from-brand-tint to-secondary-light p-6 md:flex-row md:gap-8">
          <div className="flex-1 space-y-3">
            <Badge>No evaluation round open</Badge>
            <h2 className="text-xl font-semibold text-fg">Nothing to act on yet</h2>
            <div className="rounded-lg border border-brand/25 bg-brand-tint px-4 py-3 text-sm text-fg">
              <b>Your PIP (Performance Improvement Plan) will be set by your manager</b> once leadership decides to evaluate your work.
              Nothing is needed from you right now.
            </div>
            <p className="text-xs text-muted">
              PIP stands for Performance Improvement Plan: goals, timelines and check-ins that help you grow.
            </p>
          </div>
          <StressedAtLaptop />
        </Card>

        <Card className="p-5">
          <Eyebrow>The process</Eyebrow>
          <ol className="mt-3 grid gap-4 md:grid-cols-4">
            {STEPS.map(([t, d], i) => (
              <li key={t} className="flex gap-3">
                <span
                  className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold ${i === 0 ? "bg-primary text-on-brand" : "bg-subtle text-muted"}`}
                >
                  {i + 1}
                </span>
                <div>
                  <p className="text-sm font-semibold text-fg">{t}</p>
                  <p className="text-xs text-muted">{d}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>

        <div className="grid gap-4 md:grid-cols-3">
          {LOCKED.map(([t, v]) => (
            <Card key={t} className="space-y-2 p-5">
              <Eyebrow>{t}</Eyebrow>
              <p className="text-lg font-semibold text-fg">{v}</p>
              <Badge>Locked until evaluation</Badge>
            </Card>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
