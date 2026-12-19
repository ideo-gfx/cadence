import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { createClient, getProfile } from "@/lib/supabase/server";
import { teamToday } from "@/lib/workday";
import { limitsAndUsage } from "../data";
import { ClaimForm } from "../forms";

export default async function NewClaimPage() {
  const profile = await getProfile();
  if (!profile) redirect("/");
  const today = teamToday();
  const supabase = await createClient();
  const [{ data: projects }, { limits, used }] = await Promise.all([
    supabase.from("projects").select("id, name").eq("active", true).order("name"),
    limitsAndUsage(supabase, profile.id, today),
  ]);
  return (
    <AppShell title="New claim" description="Add one or more expenses in a single claim. Save a draft any time.">
      <ClaimForm
        userId={profile.id}
        claimId={crypto.randomUUID()}
        today={today}
        projects={(projects ?? []).map((p) => ({ id: p.id as string, name: p.name as string }))}
        initialTitle=""
        initialItems={[]}
        limits={limits}
        used={used}
      />
    </AppShell>
  );
}
