import { Forward } from "@/components/Forward";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, Eyebrow, buttonClass } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { isLeadership, pipNotReady, pipRef, pipTitle, statusLabel, statusTone, type Pip } from "@/lib/pip";
import { dateLabel } from "@/lib/pip-pdf";

const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso));

/** Leadership: new plans from managers wait here. The employee sees nothing until leadership approves. */
export default async function PipApprovals() {
  const me = await getProfile();
  if (!me) redirect("/");
  if (!isLeadership(me)) return <Forward to="/home" />;
  const db = createAdminClient();
  const [{ data: waitingRows, error }, { data: decidedRows }, { data: allRows }] = await Promise.all([
    db.from("pips").select("*").eq("status", "awaiting_leadership").order("created_at", { ascending: true }),
    db.from("pips").select("*").not("leadership_decided_at", "is", null).order("leadership_decided_at", { ascending: false }).limit(20),
    db.from("pips").select("*").not("status", "in", "(draft,awaiting_leadership)").order("created_at", { ascending: false }),
  ]);
  if (error && (pipNotReady(error) || /status|leadership/.test(error.message))) return <Forward to="/home" />;
  const waiting = (waitingRows ?? []) as Pip[];
  const decided = (decidedRows ?? []) as (Pip & { leadership_decided_at: string })[];
  const everything = (allRows ?? []) as Pip[];
  const ids = [...new Set([...waiting, ...decided, ...everything].flatMap((p) => [p.employee_id, p.manager_id].filter(Boolean) as string[]))];
  const { data: ps } = ids.length ? await db.from("profiles").select("id, full_name").in("id", ids) : { data: [] };
  const nm = (id: string | null) => ((ps ?? []).find((p) => p.id === id)?.full_name as string | undefined) ?? "—";
  return (
    <AppShell title="PIP approvals" description="New plans from managers wait here. The employee sees nothing until you approve.">
      <div className="grid gap-4">
        <Card className="p-5">
          <Eyebrow>Waiting for you ({waiting.length})</Eyebrow>
          {waiting.length === 0 && <p className="mt-2 text-sm text-muted">Nothing waiting.</p>}
          {waiting.map((p) => (
            <div key={p.id} className="mt-2 flex items-center justify-between gap-3 border-t border-line-subtle pt-3">
              <div>
                <p className="text-sm font-medium text-fg">{pipTitle(p)} · {nm(p.employee_id)}</p>
                <p className="text-xs text-muted">{pipRef(p.number)} · by {nm(p.manager_id)} · {dateLabel(p.start_date)} to {dateLabel(p.end_date)}</p>
              </div>
              <Link href={`/pip/${p.id}`} className={buttonClass({ size: "sm" })}>Review</Link>
            </div>
          ))}
        </Card>
        <Card className="p-5">
          <Eyebrow>Decided</Eyebrow>
          {decided.length === 0 && <p className="mt-2 text-sm text-muted">No decisions yet.</p>}
          {decided.map((p) => (
            <Link key={p.id} href={`/pip/${p.id}`} className="mt-2 flex items-center justify-between gap-3 border-t border-line-subtle pt-2 hover:bg-hover">
              <span className="text-sm text-fg">{pipTitle(p)} · {nm(p.employee_id)}</span>
              {p.status === "draft" ? <Badge tone="danger">Sent back {when(p.leadership_decided_at)}</Badge> : <Badge tone="success">Approved {when(p.leadership_decided_at)}</Badge>}
            </Link>
          ))}
        </Card>
        <Card className="p-5">
          <Eyebrow>All PIPs ({everything.length})</Eyebrow>
          {everything.length === 0 && <p className="mt-2 text-sm text-muted">No active or past PIPs yet.</p>}
          {everything.map((p) => (
            <Link key={p.id} href={`/pip/${p.id}`} className="mt-2 flex items-center justify-between gap-3 border-t border-line-subtle pt-2 hover:bg-hover">
              <span className="text-sm text-fg">{pipTitle(p)} <span className="text-xs text-muted">· {nm(p.employee_id)} · by {nm(p.manager_id)} · {pipRef(p.number)} · ends {dateLabel(p.end_date)}</span></span>
              <Badge tone={statusTone[p.status]}>{statusLabel[p.status]}</Badge>
            </Link>
          ))}
        </Card>
      </div>
    </AppShell>
  );
}
