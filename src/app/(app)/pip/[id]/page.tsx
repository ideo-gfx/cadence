import { Forward } from "@/components/Forward";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, Eyebrow, buttonClass } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import {
  checkInText, hiddenFromEmployee, isLeadership, pipTitle, itemLabel, itemTone, pipNotReady, pipRef, statusLabel, statusTone,
  type Pip, type PipDeliverable, type PipGoal, type PipNote,
} from "@/lib/pip";
import { dateLabel } from "@/lib/pip-pdf";
import { PipApproval, SendDraftButton, WithdrawButton } from "../Controls";
import { StatusEditor } from "./StatusEditor";

const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).format(new Date(iso));

export default async function PipDetail({ params }: { params: Promise<{ id: string }> }) {
  const me = await getProfile();
  if (!me) redirect("/");
  const { id } = await params;
  const db = createAdminClient();
  const { data: pipRow, error } = await db.from("pips").select("*").eq("id", id).maybeSingle();
  if (error && pipNotReady(error)) return <Forward to="/pip" />;
  const pip = pipRow as Pip | null;
  if (!pip) notFound();
  // Who may read it: the employee, their manager, HR and leadership (the same people the acceptance email goes to).
  const allowed = pip.employee_id === me.id || pip.manager_id === me.id || me.is_hr || isLeadership(me);
  if (!allowed) notFound();
  // The employee only sees a plan once leadership has approved it.
  if (pip.employee_id === me.id && pip.manager_id !== me.id && hiddenFromEmployee(pip.status)) notFound();
  const [{ data: goals }, { data: dels }, { data: notes }, { data: people }] = await Promise.all([
    db.from("pip_goals").select("*").eq("pip_id", id).order("position"),
    db.from("pip_deliverables").select("*").eq("pip_id", id).order("position"),
    db.from("pip_notes").select("*").eq("pip_id", id).order("created_at", { ascending: false }),
    db.from("profiles").select("id, full_name").in("id", [pip.employee_id, pip.manager_id].filter(Boolean) as string[]),
  ]);
  const name = (uid: string | null) => (people ?? []).find((p) => p.id === uid)?.full_name as string | undefined;
  const g = (goals ?? []) as PipGoal[];
  const d = (dels ?? []) as PipDeliverable[];
  // What leadership wrote to the manager, and the approval back-and-forth, stay away from the employee.
  const employeeOnly = pip.employee_id === me.id && pip.manager_id !== me.id;
  const { data: lead } = employeeOnly ? await db.from("profiles").select("id").eq("role", "executive") : { data: [] };
  const leaders = new Set((lead ?? []).map((p) => p.id as string));
  const n = ((notes ?? []) as PipNote[]).filter((x) =>
    !employeeOnly || (x.kind === "note" ? !leaders.has(x.author_id ?? "") : !/^(Sent back to the manager|Withdrawn from leadership)/.test(x.body)),
  );
  const isManager = pip.manager_id === me.id;
  const isEmployee = pip.employee_id === me.id;
  const live = pip.status !== "draft" && pip.status !== "awaiting_leadership" && pip.status !== "awaiting_acceptance";

  return (
    <AppShell
      title={pipTitle(pip)}
      description={`${name(pip.employee_id) ?? "Employee"} · ${pipRef(pip.number)} · ${dateLabel(pip.start_date)} to ${dateLabel(pip.end_date)}${pip.accepted_at ? ` · accepted ${when(pip.accepted_at)}` : ""}`}
      actions={
        <>
          <Badge tone={statusTone[pip.status]}>{statusLabel[pip.status]}</Badge>
          {pip.accepted_at && <Link href={`/pip/${id}/agreement`} className={buttonClass({ variant: "secondary" })}>Download agreement</Link>}
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <div className="grid content-start gap-5">
          {pip.status === "awaiting_leadership" && isManager && (
            <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
              <p className="text-sm text-fg-secondary">Waiting for leadership approval. The employee can&apos;t see this plan until leadership approves it.</p>
              <WithdrawButton id={id} />
            </Card>
          )}
          {pip.status === "awaiting_leadership" && isLeadership(me) && (
            <Card className="p-5">
              <Eyebrow>Your decision</Eyebrow>
              <div className="mt-3"><PipApproval id={id} /></div>
            </Card>
          )}
          {pip.status === "draft" && isManager && (
            <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
              <p className="text-sm text-fg-secondary">This is a draft. Send it to leadership for approval; the employee sees it only after leadership approves.</p>
              <SendDraftButton id={id} />
            </Card>
          )}
          <Card className="p-5">
            {(isManager || isEmployee) && live ? (
              <StatusEditor id={id} status={pip.status} goals={g} deliverables={d} asEmployee={!isManager} />
            ) : (
              <div className="grid gap-5">
                <div>
                  <Eyebrow>Goals</Eyebrow>
                  {g.map((x) => (
                    <div key={x.id} className="flex items-center justify-between gap-3 border-t border-line-subtle py-2.5 first:mt-2">
                      <span className="text-sm font-medium text-fg">{x.text}</span><Badge tone={itemTone[x.status]}>{itemLabel[x.status]}</Badge>
                    </div>
                  ))}
                </div>
                {d.length > 0 && (
                  <div>
                    <Eyebrow>Deliverables</Eyebrow>
                    {d.map((x) => (
                      <div key={x.id} className="flex items-start justify-between gap-3 border-t border-line-subtle py-2.5 first:mt-2">
                        <div><p className="text-sm font-medium text-fg">{x.name}</p><p className="text-xs text-muted">{[x.description, x.due_date ? `Due ${dateLabel(x.due_date)}` : ""].filter(Boolean).join(" · ")}</p></div>
                        <Badge tone={itemTone[x.status]}>{itemLabel[x.status]}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
        <div className="grid content-start gap-5">
          <Card className="p-5">
            <Eyebrow>Plan</Eyebrow>
            <p className="mt-2 text-sm text-fg">Manager: {name(pip.manager_id) ?? "—"}</p>
            <p className="text-sm text-fg">Check-ins: {checkInText(pip)}</p>
            {pip.reason && <p className="mt-2 text-sm text-fg-secondary">{pip.reason}</p>}
          </Card>
          <Card className="p-5">
            <Eyebrow>Check-ins and activity</Eyebrow>
            <ul className="mt-2 grid gap-2">
              {n.map((x) => (
                <li key={x.id} className="text-sm text-fg">
                  {x.kind === "note" ? <span>{x.body}</span> : <span className="text-muted">{x.body}</span>}
                  <span className="ml-2 text-xs text-muted">{when(x.created_at)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
