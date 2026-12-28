import { Forward } from "@/components/Forward";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Card, EmptyState, buttonClass } from "@/components/ui";
import { canManageChecklists, checklistNotReady, type ChecklistKind, type TemplateTask } from "@/lib/checklists";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { TemplateForm } from "../Controls";

export default async function Templates({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const me = await getProfile();
  if (!me) redirect("/");
  if (!canManageChecklists(me)) return <Forward to="/onboarding" />;
  const { kind: asked } = await searchParams;
  const kind: ChecklistKind = asked === "offboarding" ? "offboarding" : "onboarding";
  const { data, error } = await createAdminClient().from("checklist_template_tasks").select("*").eq("kind", kind).order("position");
  if (checklistNotReady(error)) {
    return (
      <AppShell title="Checklist templates">
        <EmptyState title="Checklists aren't switched on yet">Run supabase/migrations/0042_onboarding_checklists.sql first.</EmptyState>
      </AppShell>
    );
  }
  const tasks = (data ?? []) as TemplateTask[];
  const anchor = kind === "onboarding" ? "the joining date" : "the last working day";
  return (
    <AppShell
      title="Checklist templates"
      description="Edit the steps once. New joiners and leavers get a fresh copy; checklists already started keep theirs."
      actions={<Link href="/onboarding" className={buttonClass({ variant: "secondary" })}>← Back</Link>}
    >
      <div className="mb-4 inline-flex overflow-hidden rounded-lg border border-line">
        {(["onboarding", "offboarding"] as const).map((k) => (
          <Link key={k} href={`/onboarding/templates?kind=${k}`} className={`px-4 py-1.5 text-sm ${kind === k ? "bg-primary text-on-brand" : "text-fg-secondary hover:bg-hover"}`}>{k === "onboarding" ? "Onboarding" : "Offboarding"}</Link>
        ))}
      </div>
      <Card className="p-5">
        <p className="mb-2 text-sm text-muted">The number is days from {anchor}. Negative means before. Tasks tagged Auto tick themselves from data Cadence already has.</p>
        <div className="divide-y divide-line-subtle">
          {tasks.map((t) => <TemplateForm key={t.id + t.title + t.due_offset + t.phase + t.owner + t.detail} kind={kind} task={t} />)}
        </div>
      </Card>
      <Card className="mt-4 p-5">
        <h2 className="text-md font-semibold">Add a step</h2>
        <TemplateForm key={tasks.length} kind={kind} />
      </Card>
    </AppShell>
  );
}
