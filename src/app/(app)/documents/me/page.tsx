import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { getProfile } from "@/lib/supabase/server";
import { PersonVault } from "../PersonVault";
import { Policies } from "../Policies";

export default async function MyDocumentsPage() {
  const profile = await getProfile();
  if (!profile) redirect("/");
  return (
    <AppShell title="My documents" description="Your files, kept by HR. View only. If something is wrong, raise an issue.">
      <PersonVault userId={profile.id} editable={false} own />
      <div className="mt-8"><Policies editable={false} /></div>
    </AppShell>
  );
}
