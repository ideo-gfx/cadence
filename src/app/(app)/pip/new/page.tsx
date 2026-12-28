import { Forward } from "@/components/Forward";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Card, EmptyState } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { canCreatePip } from "@/lib/pip";
import { teamToday } from "@/lib/workday";
import { PipForm } from "../PipForm";

export default async function NewPipPage() {
  const me = await getProfile();
  if (!me) redirect("/");
  if (!canCreatePip(me)) return <Forward to="/pip" />;
  const db = createAdminClient();
  const [{ data: reports }, { data: open }] = await Promise.all([
    db.from("profiles").select("id, full_name, email").eq("manager_id", me.id).eq("active", true).order("full_name"),
    db.from("pips").select("employee_id").neq("status", "completed"),
  ]);
  const busy = new Set((open ?? []).map((p) => p.employee_id as string));
  const list = (reports ?? []).filter((r) => !busy.has(r.id as string)).map((r) => ({ id: r.id as string, name: ((r.full_name as string) || (r.email as string)) }));
  return (
    <AppShell title="Create PIP" description="Set goals and deliverables for one of your direct reports.">
      {list.length === 0 ? (
        <EmptyState title="Nobody to create a PIP for">Everyone who reports to you already has a PIP that isn&apos;t completed, or you have no direct reports.</EmptyState>
      ) : (
        <Card className="p-5"><PipForm reports={list} today={teamToday()} /></Card>
      )}
    </AppShell>
  );
}
