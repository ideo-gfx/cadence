import { Forward } from "@/components/Forward";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { createClient, getProfile, homeFor, type Profile } from "@/lib/supabase/server";
import { statusOf } from "@/lib/people";
import { canEditPerson } from "@/lib/people";
import { teamToday } from "@/lib/workday";
import { ProfileRequests, type PendingChange } from "./profile-requests";
import { WelcomeEmailButton, XmasGreetingButton } from "./welcome-button";
import { AddMember, PeopleList, type ManagerOption, type PersonView } from "./people-list";

export default async function PeoplePage() {
  const profile = await getProfile();
  if (!profile) redirect("/");
  if (!profile.is_admin && !profile.is_hr) return <Forward to={homeFor[profile.role]} />;
  const isAdmin = profile.is_admin;
  const today = teamToday();

  const supabase = await createClient();
  const [{ data }, { data: delegateData }] = await Promise.all([
    supabase.from("profiles").select("*").order("full_name"),
    supabase.from("approval_delegates").select("manager_id, delegate_id, ends_on").gte("ends_on", today),
  ]);
  const rows = (data ?? []) as Profile[];
  // The HR flag comes from migration 0010, HR details from 0011. Until they run, don't offer them.
  const hrReady = rows.some((p) => "is_hr" in p);
  const detailsReady = rows.some((p) => "joined_on" in p);
  // The Intern role and the role ranking come from migration 0015.
  const ranksReady = rows.some((p) => "is_intern" in p);

  // Profile changes people asked for (migration 0018); only admins review them.
  let pendingChanges: PendingChange[] = [];
  if (isAdmin) {
    const { data: reqs } = await supabase
      .from("profile_change_requests")
      .select("id, user_id, full_name, employee_code, designation")
      .eq("state", "pending")
      .order("created_at");
    pendingChanges = (reqs ?? []).flatMap((q) => {
      const p = rows.find((x) => x.id === q.user_id);
      if (!p) return [];
      return [
        {
          id: q.id as string,
          person: p.full_name || p.email,
          current: { name: p.full_name, code: p.employee_code ?? "", designation: p.designation ?? "" },
          full_name: q.full_name as string | null,
          employee_code: q.employee_code as string | null,
          designation: q.designation as string | null,
        },
      ];
    });
  }

  const people: PersonView[] = rows
    .map((p) => ({
      id: p.id,
      email: p.email,
      full_name: p.full_name,
      role: p.role,
      manager_id: p.manager_id,
      is_admin: p.is_admin,
      is_hr: Boolean(p.is_hr),
      is_intern: Boolean(p.is_intern),
      // Before migration 0015 the database doesn't rank people; admins edit all, HR edits all but admins.
      canEdit: ranksReady ? canEditPerson(profile, p) : profile.is_admin || !p.is_admin,
      active: p.active,
      must_change_password: p.must_change_password,
      employee_code: p.employee_code ?? "",
      designation: p.designation ?? "",
      joined_on: p.joined_on ?? null,
      last_working_day: p.last_working_day ?? null,
    }))
    // Current people first, then those who've left; by name within each.
    .sort(
      (a, b) =>
        Number(statusOf(a) === "left") - Number(statusOf(b) === "left") ||
        (a.full_name || a.email).localeCompare(b.full_name || b.email),
    );

  // Anyone active can be a manager. Picking an employee makes them a manager.
  const managers: ManagerOption[] = people
    .filter((p) => p.active)
    .map((p) => ({ id: p.id, name: p.full_name || p.email, isManager: p.role !== "employee" }));

  // Someone leaving who still manages people or backs up a manager: say so, so an
  // admin moves the reporting lines before they go.
  const delegates = (delegateData ?? []) as { manager_id: string; delegate_id: string }[];
  const warnings: Record<string, string> = {};
  for (const p of people) {
    if (!p.last_working_day || !p.active) continue;
    const reports = people.filter((x) => x.active && x.manager_id === p.id).length;
    const backups = delegates.filter((d) => d.delegate_id === p.id).length;
    const parts = [
      reports && `${reports} ${reports === 1 ? "person reports" : "people report"} to them`,
      backups && `they're a backup approver for ${backups} manager${backups === 1 ? "" : "s"}`,
    ].filter(Boolean);
    if (parts.length) warnings[p.id] = `Leaving, but ${parts.join(" and ")}. Move them to someone else before their last day.`;
  }

  return (
    <AppShell
      profile={profile}
      title="People"
      description={
        isAdmin
          ? "Everyone in Cadence: their status, details and reporting manager."
          : "Everyone in Cadence. You keep their employee details; roles and reporting managers are set by an admin."
      }
      actions={<div className="flex items-center gap-3">{today === "2026-12-24" && <XmasGreetingButton />}{isAdmin && <WelcomeEmailButton />}{isAdmin && <AddMember managers={managers} isAdmin={isAdmin} detailsReady={detailsReady} ranksReady={ranksReady} today={today} />}</div>}
    >
      <ProfileRequests requests={pendingChanges} />
      <PeopleList
        people={people}
        managers={managers}
        isAdmin={isAdmin}
        hrReady={hrReady}
        detailsReady={detailsReady}
        ranksReady={ranksReady}
        myId={profile.id}
        today={today}
        warnings={warnings}
      />
      {detailsReady && (
        <p className="mt-3 text-xs text-muted">
          Tenure is counted from the joining date. Setting a last working day cancels leave booked after it, and Cadence switches the person off the night after that day. Their history stays.
        </p>
      )}
    </AppShell>
  );
}
