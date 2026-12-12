import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getProfile } from "@/lib/supabase/server";
import { PersonPayroll } from "../PersonPayroll";

export default async function MyPayrollPage() {
  const profile = await getProfile();
  if (!profile) redirect("/");
  return (
    <AppShell title="My payroll" description="Your pay, bank details and payslips. View only.">
      <PersonPayroll userId={profile.id} editable={false} own />
    </AppShell>
  );
}
