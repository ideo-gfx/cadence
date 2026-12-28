import { Forward } from "@/components/Forward";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { EmptyState } from "@/components/ui";
import { loadJoining, needsEmployee } from "@/lib/joining";
import { createClient, getProfile } from "@/lib/supabase/server";
import { JoiningWizard } from "./form";

export default async function JoiningPage() {
  const me = await getProfile();
  if (!me) redirect("/");
  const { ready, data } = await loadJoining(await createClient(), me.id);
  if (data && !needsEmployee(data.form)) return <Forward to="/documents/me" />;
  return (
    <AppShell title="Your joining form" description="Upload your documents once. HR checks them and runs your background verification.">
      {data ? (
        <JoiningWizard data={data} />
      ) : (
        <EmptyState title={ready ? "No form to fill in yet" : "The joining form isn't switched on yet"}>
          {ready ? "It appears here when HR sends it to you." : "Run supabase/migrations/0046_joining_form.sql once in the Supabase SQL Editor, then refresh this page."}
        </EmptyState>
      )}
    </AppShell>
  );
}
