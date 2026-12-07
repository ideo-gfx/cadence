import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Card, Eyebrow } from "@/components/ui";
import { createClient, getProfile, homeFor, type Profile } from "@/lib/supabase/server";
import { AddPersonForm, PersonRow } from "./forms";

export default async function PeoplePage() {
  const profile = await getProfile();
  if (!profile) redirect("/");
  if (!profile.is_admin) redirect(homeFor[profile.role]);

  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("*")
    .order("active", { ascending: false })
    .order("full_name");
  const people = (data ?? []) as Profile[];
  // The HR flag comes from migration 0010. Until it's run, don't offer it.
  const hrReady = (data ?? []).some((p) => "is_hr" in p);
  // Anyone active can be a manager. Picking an employee makes them a manager.
  const managers = people
    .filter((p) => p.active)
    .map((p) => ({ id: p.id, name: p.full_name || p.email, isManager: p.role !== "employee" }));

  return (
    <AppShell profile={profile} title="People" description="Who can sign in, their role, and who they report to.">
      <section>
        <Eyebrow>Add a person</Eyebrow>
        <Card className="mt-3 p-5">
          <p className="mb-4 text-sm text-fg-secondary">
            Give them a temporary password and share it with them. The first time they sign in, Cadence asks them to choose their own before they can carry on.
          </p>
          <AddPersonForm managers={managers} />
        </Card>
      </section>

      <section className="mt-12">
        <Eyebrow>Everyone ({people.length})</Eyebrow>
        <Card className="mt-3 overflow-hidden">
          <ul className="divide-y divide-line-subtle">
            {people.map((p) => (
              <li key={p.id} className="p-5">
                <PersonRow
                  person={p}
                  isSelf={p.id === profile.id}
                  managers={managers.filter((m) => m.id !== p.id)}
                  hrReady={hrReady}
                />
              </li>
            ))}
          </ul>
        </Card>
      </section>
    </AppShell>
  );
}
