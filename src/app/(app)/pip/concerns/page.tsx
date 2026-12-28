import { Forward } from "@/components/Forward";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, Eyebrow } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { concernLabel, concernStatusLabel, concernTone, isLeadership, pipNotReady, type Concern } from "@/lib/pip";
import { ConcernDecision } from "../Controls";

const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso));

/** Leadership: concerns a manager approved need a decision; ones a manager rejected are for information. */
export default async function PipConcerns() {
  const me = await getProfile();
  if (!me) redirect("/");
  if (!isLeadership(me)) return <Forward to="/home" />;
  const db = createAdminClient();
  const { data, error } = await db.from("pip_concerns").select("*").neq("status", "pending_manager").order("created_at", { ascending: false });
  if (error && pipNotReady(error)) return <Forward to="/home" />;
  const list = (data ?? []) as Concern[];
  const ids = [...new Set(list.flatMap((c) => [c.employee_id, c.manager_id].filter(Boolean) as string[]))];
  const { data: ps } = ids.length ? await db.from("profiles").select("id, full_name").in("id", ids) : { data: [] };
  const nm = (id: string | null) => ((ps ?? []).find((p) => p.id === id)?.full_name as string | undefined) ?? "—";
  const needs = list.filter((c) => c.status === "pending_leadership");
  const info = list.filter((c) => c.status === "rejected_by_manager");
  const done = list.filter((c) => c.status === "approved" || c.status === "rejected_by_leadership");
  return (
    <AppShell title="PIP concerns" description="Manager-approved concerns need your decision. Ones a manager rejected are for information.">
      <div className="grid gap-4">
        <Card className="p-5">
          <Eyebrow>Needs your approval</Eyebrow>
          {needs.length === 0 && <p className="mt-2 text-sm text-muted">Nothing waiting.</p>}
          {needs.map((c) => (
            <div key={c.id} className="mt-2 border-t border-line-subtle pt-3">
              <div className="flex items-center justify-between gap-3"><b className="text-sm text-fg">{nm(c.employee_id)} · {concernLabel[c.kind]} · {when(c.created_at)}</b><Badge tone="warning">Manager approved</Badge></div>
              <p className="mt-1 text-sm text-fg-secondary">&quot;{c.body}&quot;{c.need && <span className="text-muted"> Asks: {c.need}</span>}</p>
              {c.manager_note && <p className="mt-1 text-xs text-muted">{nm(c.manager_id)}&apos;s note: &quot;{c.manager_note}&quot;</p>}
              <ConcernDecision id={c.id} by="leadership" />
            </div>
          ))}
        </Card>
        <Card className="p-5">
          <Eyebrow>For your information</Eyebrow>
          {info.length === 0 && <p className="mt-2 text-sm text-muted">Nothing here.</p>}
          {info.map((c) => (
            <div key={c.id} className="mt-2 flex items-start justify-between gap-3 border-t border-line-subtle pt-2">
              <div><b className="text-sm text-fg">{nm(c.employee_id)} · {concernLabel[c.kind]} · {when(c.created_at)}</b>
                <p className="text-xs text-muted">Rejected by {nm(c.manager_id)}.{c.manager_note ? ` Note: "${c.manager_note}"` : ""} No action needed.</p></div>
              <Badge tone="neutral">Rejected by manager</Badge>
            </div>
          ))}
        </Card>
        {done.length > 0 && (
          <Card className="p-5">
            <Eyebrow>Decided</Eyebrow>
            {done.map((c) => (
              <div key={c.id} className="mt-2 flex items-center justify-between gap-3 border-t border-line-subtle pt-2 text-sm text-fg">
                <span>{nm(c.employee_id)} · {concernLabel[c.kind]} · {when(c.created_at)}</span><Badge tone={concernTone[c.status]}>{concernStatusLabel[c.status]}</Badge>
              </div>
            ))}
          </Card>
        )}
      </div>
    </AppShell>
  );
}
