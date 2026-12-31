import { Forward } from "@/components/Forward";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { EmptyState } from "@/components/ui";
import { loadJoining, needsEmployee } from "@/lib/joining";
import { createClient, getProfile } from "@/lib/supabase/server";
import { JoiningWizard, type EmployeeId } from "./form";

export default async function JoiningPage() {
  const me = await getProfile();
  if (!me) redirect("/");
  const supabase = await createClient();
  const [{ ready, data }, { data: pending }] = await Promise.all([
    loadJoining(supabase, me.id),
    supabase.from("profile_change_requests").select("employee_code").eq("user_id", me.id).eq("state", "pending").maybeSingle(),
  ]);
  const employeeId: EmployeeId = me.employee_code
    ? { value: me.employee_code, state: "set" }
    : pending?.employee_code
      ? { value: pending.employee_code, state: "waiting" }
      : { value: "", state: pending ? "blocked" : "open" };
  if (data && !needsEmployee(data.form)) return <Forward to="/documents/me" />;
  return (
    <AppShell title="Your joining form" description="Upload your documents once. HR checks them and runs your background verification.">
      {data ? (
        <JoiningWizard data={data} employeeId={employeeId} />
      ) : (
        <EmptyState title={ready ? "No form to fill in yet" : "The joining form isn't switched on yet"}>
          {ready ? "It appears here when HR sends it to you." : "Run supabase/migrations/0046_joining_form.sql once in the Supabase SQL Editor, then refresh this page."}
        </EmptyState>
      )}
    </AppShell>
  );
}
