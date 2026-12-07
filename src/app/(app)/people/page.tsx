import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Card, Eyebrow } from "@/components/ui";
import { createClient, getProfile, homeFor, type Profile } from "@/lib/supabase/server";
import { teamToday } from "@/lib/workday";
import { AddPersonForm, HrDetailsForm, HrPersonRow, PersonRow } from "./forms";

export default async function PeoplePage() {
  const profile = await getProfile();
  if (!profile) redirect("/");
  if (!profile.is_admin && !profile.is_hr) redirect(homeFor[profile.role]);
  const isAdmin = profile.is_admin;

  const supabase = await createClient();
  const [{ data }, { data: delegateData }] = await Promise.all([
    supabase.from("profiles").select("*").order("active", { ascending: false }).order("full_name"),
    supabase.from("approval_delegates").select("manager_id, delegate_id, ends_on").gte("ends_on", teamToday()),
  ]);
  const people = (data ?? []) as Profile[];
  // The HR flag comes from migration 0010, HR details from 0011. Until they run, don't offer them.
  const hrReady = (data ?? []).some((p) => "is_hr" in p);
  const detailsReady = (data ?? []).some((p) => "joined_on" in p);
  // Anyone active can be a manager. Picking an employee makes them a manager.
  const managers = people
    .filter((p) => p.active)
    .map((p) => ({ id: p.id, name: p.full_name || p.email, isManager: p.role !== "employee" }));
  const nameOf = (id: string | null) => {
    const p = people.find((x) => x.id === id);
    return p ? p.full_name || p.email : undefined;
  };

  // Someone leaving who still manages people or backs up a manager: say so, so
  // an admin moves the reporting lines before they go.
  const delegates = (delegateData ?? []) as { manager_id: string; delegate_id: string }[];
  const leavingWarning = (p: Profile) => {
    if (!p.last_working_day || !p.active) return undefined;
    const reports = people.filter((x) => x.active && x.manager_id === p.id).length;
    const backups = delegates.filter((d) => d.delegate_id === p.id).length;
    const parts = [
      reports && `${reports} ${reports === 1 ? "person reports" : "people report"} to them`,
      backups && `they're a backup approver for ${backups} manager${backups === 1 ? "" : "s"}`,
    ].filter(Boolean);
    return parts.length ? `Leaving, but ${parts.join(" and ")}. Ask an admin to move them before their last day.` : undefined;
  };

  return (
    <AppShell
      profile={profile}
      title="People"
      description={
        isAdmin
          ? "Who can sign in, their role, who they report to, and their HR details."
          : "Add people, and keep their employee details, joining dates and last working days. Roles and reporting lines are set by an admin."
      }
    >
      <section>
        <Eyebrow>Add a person</Eyebrow>
        <Card className="mt-3 p-5">
          <p className="mb-4 text-sm text-fg-secondary">
            Give them a temporary password and share it with them. The first time they sign in, Cadence asks them to choose their own before they can carry on.
          </p>
          <AddPersonForm managers={managers} detailsReady={detailsReady} />
        </Card>
      </section>

      <section className="mt-12">
        <Eyebrow>Everyone ({people.length})</Eyebrow>
        <Card className="mt-3 overflow-hidden">
          <ul className="divide-y divide-line-subtle">
            {people.map((p) => (
              <li key={p.id} className="space-y-4 p-5">
                {isAdmin ? (
                  <>
                    <PersonRow
                      person={p}
                      isSelf={p.id === profile.id}
                      managers={managers.filter((m) => m.id !== p.id)}
                      hrReady={hrReady}
                    />
                    {detailsReady && (
                      <div className="border-t border-line-subtle pt-4">
                        <HrDetailsForm person={p} warning={leavingWarning(p)} />
                      </div>
                    )}
                  </>
                ) : (
                  <HrPersonRow person={p} managerName={nameOf(p.manager_id)} warning={leavingWarning(p)} />
                )}
              </li>
            ))}
          </ul>
        </Card>
        {detailsReady && (
          <p className="mt-3 text-xs text-muted">
            Setting a last working day cancels any leave booked after it. The night after that day, Cadence switches the person off so they can&apos;t sign in; their history stays.
          </p>
        )}
      </section>
    </AppShell>
  );
}
