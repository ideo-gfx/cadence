import { Forward } from "@/components/Forward";
import Link from "next/link";
import { Icon, buttonClass } from "@/components/ui";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { createClient, getProfile } from "@/lib/supabase/server";
import { PersonVault } from "../PersonVault";

export default async function PersonDocumentsPage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  const { id } = await params;
  if (id === profile.id) return <Forward to="/documents/me" />;
  const sees = profile.is_admin || profile.is_hr || profile.role === "executive";
  if (!sees) return <Forward to="/documents" />;
  const supabase = await createClient();
  const { data: p } = await supabase.from("profiles").select("full_name, email, employee_code, designation, joined_on").eq("id", id).maybeSingle();
  if (!p) notFound();
  const edits = profile.is_admin || profile.is_hr;
  const { data: joined } = await supabase.from("joining_forms").select("user_id").eq("user_id", id).maybeSingle();
  return (
    <AppShell
      title={p.full_name || p.email}
      description={[p.employee_code, p.designation].filter(Boolean).join(" · ") + (edits ? "" : " · View only")}
      actions={<Link href="/documents" className="text-sm text-fg-secondary hover:text-fg"><Icon name="arrow-left" size={16} className="mr-1 inline align-[-3px]" />All people</Link>}
    >
      {joined && <div className="mb-5"><Link href={`/documents/${id}/joining`} className={buttonClass({ variant: "secondary" })}>Open joining form<Icon name="arrow-right" size={16} /></Link></div>}
      <PersonVault userId={id} editable={edits} own={false} />
    </AppShell>
  );
}
