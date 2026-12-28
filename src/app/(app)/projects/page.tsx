import { Forward } from "@/components/Forward";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Card, EmptyState, Eyebrow } from "@/components/ui";
import { directory } from "@/lib/directory";
import { canEditProjects, createClient, getProfile, homeFor } from "@/lib/supabase/server";
import { billingTypeLabel, type BillingType } from "@/lib/billing";
import { AddProjectForm, ProjectRow } from "./forms";

export default async function ProjectsPage() {
  const profile = await getProfile();
  if (!profile) redirect("/");
  if (!canEditProjects(profile)) return <Forward to={homeFor[profile.role]} />;

  const supabase = await createClient();
  const [{ data }, { data: peopleData }] = await Promise.all([
    supabase.from("projects").select("id, name, active, lead_id").order("active", { ascending: false }).order("name"),
    directory().then((d) => ({ data: d.filter((p) => p.active) })),
  ]);
  const projects = data ?? [];
  // Billing terms are visible to admins, managers and leadership only.
  const seesBilling = profile.is_admin || profile.role === "manager" || profile.role === "executive";
  const { data: termsData } = seesBilling ? await supabase.from("project_billing").select("project_id, billing_type") : { data: null };
  const typeOf = new Map((termsData ?? []).map((t) => [t.project_id as string, t.billing_type as BillingType]));
  const leads = (peopleData ?? []).map((p) => ({ id: p.id as string, name: (p.full_name || p.email) as string }));

  return (
    <AppShell
      profile={profile}
      title="Projects and clients"
      description="The list people pick from when they log a task. A project’s lead reviews the tasks logged on it. Untick “In use” to hide one without losing its history."
    >
      <section>
        <Eyebrow>Add a project or client</Eyebrow>
        <Card className="mt-3 p-5">
          <AddProjectForm />
        </Card>
      </section>
      <section className="mt-12">
        <Eyebrow>All ({projects.length})</Eyebrow>
        {projects.length === 0 ? (
          <div className="mt-3">
            <EmptyState title="No projects yet">Add the projects and clients your team works on.</EmptyState>
          </div>
        ) : (
          <Card className="mt-3 overflow-hidden">
            <ul className="divide-y divide-line-subtle">
              {projects.map((p) => (
                <li key={p.id} className="p-4">
                  <ProjectRow
                    project={p}
                    leads={leads}
                    billing={
                      seesBilling
                        ? (() => {
                            const t = typeOf.get(p.id) ?? "internal";
                            return { billable: t !== "internal", label: billingTypeLabel[t] };
                          })()
                        : null
                    }
                  />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
    </AppShell>
  );
}
