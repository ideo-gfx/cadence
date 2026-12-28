import { Forward } from "@/components/Forward";
import Link from "next/link";
import { Icon } from "@/components/ui";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { createClient, getProfile } from "@/lib/supabase/server";
import { PersonPayroll } from "../PersonPayroll";

export default async function PersonPayrollPage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  const { id } = await params;
  if (id === profile.id) return <Forward to="/payroll/me" />;
  const sees = profile.is_admin || profile.is_hr || profile.role === "executive";
  if (!sees) return <Forward to="/payroll" />;
  const supabase = await createClient();
  const { data: person } = await supabase.from("profiles").select("full_name, email, employee_code, designation").eq("id", id).maybeSingle();
  if (!person) notFound();
  const edits = profile.is_admin || profile.is_hr;
  return (
    <AppShell
      title={person.full_name || person.email}
      description={[person.employee_code, person.designation].filter(Boolean).join(" · ") + (edits ? "" : " · View only")}
      actions={<Link href="/payroll" className="text-sm text-fg-secondary hover:text-fg"><Icon name="arrow-left" size={16} className="mr-1 inline align-[-3px]" />All payroll</Link>}
    >
      <PersonPayroll userId={id} editable={edits} own={false} />
    </AppShell>
  );
}
