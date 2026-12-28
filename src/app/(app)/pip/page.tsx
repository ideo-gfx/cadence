import { Forward } from "@/components/Forward";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, Eyebrow, buttonClass, cx } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import {
  FULL_NAME, canCreatePip, pipTitle, concernLabel, concernStatusLabel, concernTone, hasPipSection, isLive, itemLabel, itemTone, pipNotReady, pipRef, statusLabel, statusTone,
  type Concern, type Pip, type PipDeliverable, type PipGoal,
} from "@/lib/pip";
import { dateLabel } from "@/lib/pip-pdf";
import { AcceptButton, ConcernDecision, ConcernForm } from "./Controls";
import { StressedAtLaptop } from "./Illustration";

const STEPS = [
  ["Leadership decides", "Opens an evaluation round for the team."],
  ["Manager sets your PIP", "Adds goals, deliverables and check-in dates."],
  ["Check-ins", "You and your manager review progress."],
  ["Review & feedback", "Final review; you see the outcome here."],
] as const;
const LOCKED = [["My PIP plan", "Not set yet"], ["Goals & timelines", "Added by your manager"], ["Feedback & reviews", "Nothing yet"]] as const;
const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso));

export default async function PipPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const me = await getProfile();
  if (!me) redirect("/");
  // Not for admin or leadership (leadership decides concerns on their own screen).
  if (!hasPipSection(me)) return <Forward to={me.role === "executive" ? "/pip/approvals" : "/home"} />;
  const { tab } = await searchParams;
  const isManager = canCreatePip(me);
  const db = createAdminClient();

  const [mine, myConcerns] = await Promise.all([
    db.from("pips").select("*").eq("employee_id", me.id).not("status", "in", "(draft,awaiting_leadership)").order("created_at", { ascending: false }).limit(1),
    db.from("pip_concerns").select("*").eq("employee_id", me.id).order("created_at", { ascending: false }),
  ]);
  if (mine.error && pipNotReady(mine.error)) {
    return <AppShell title="PIP & Review"><EmptyState title="PIP & Review isn't switched on yet">Run supabase/migrations/0034_pip.sql once in the Supabase SQL Editor, then refresh this page.</EmptyState></AppShell>;
  }
  const pip = ((mine.data ?? [])[0] ?? null) as Pip | null;
  const concerns = (myConcerns.data ?? []) as Concern[];
  let goals: PipGoal[] = [], dels: PipDeliverable[] = [], managerName = "your manager";
  if (pip) {
    const [g, d, m] = await Promise.all([
      db.from("pip_goals").select("*").eq("pip_id", pip.id).order("position"),
      db.from("pip_deliverables").select("*").eq("pip_id", pip.id).order("position"),
      pip.manager_id ? db.from("profiles").select("full_name").eq("id", pip.manager_id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    goals = (g.data ?? []) as PipGoal[];
    dels = (d.data ?? []) as PipDeliverable[];
    if (m.data?.full_name) managerName = m.data.full_name as string;
  }

  // Manager data.
  let team: (Pip & { employee: string })[] = [];
  let pending: (Concern & { employee: string })[] = [];
  let decided: (Concern & { employee: string })[] = [];
  if (isManager) {
    const [{ data: ps }, { data: cs }] = await Promise.all([
      db.from("pips").select("*").eq("manager_id", me.id).order("created_at", { ascending: false }),
      db.from("pip_concerns").select("*").eq("manager_id", me.id).order("created_at", { ascending: false }),
    ]);
    const ids = [...new Set([...(ps ?? []).map((p) => p.employee_id as string), ...(cs ?? []).map((c) => c.employee_id as string)])];
    const { data: names } = ids.length ? await db.from("profiles").select("id, full_name").in("id", ids) : { data: [] };
    const nm = (id: string) => (names ?? []).find((n) => n.id === id)?.full_name as string ?? "Employee";
    team = ((ps ?? []) as Pip[]).map((p) => ({ ...p, employee: nm(p.employee_id) }));
    const all = ((cs ?? []) as Concern[]).map((c) => ({ ...c, employee: nm(c.employee_id) }));
    pending = all.filter((c) => c.status === "pending_manager");
    decided = all.filter((c) => c.status !== "pending_manager");
  }
  const showConcerns = isManager && tab === "concerns";
  const tabLink = (href: string, label: string, on: boolean, count?: number) => (
    <Link href={href} className={cx("rounded-full border px-3 py-1 text-xs", on ? "border-primary bg-primary-light font-semibold text-brand-fg" : "border-line text-fg-secondary hover:bg-hover")}>
      {label}{count ? <span className="ml-1 font-semibold text-brand-fg">{count}</span> : null}
    </Link>
  );

  // ---- Employee section ----
  const employee = (
    <div className="space-y-4">
      {!pip ? (
        <>
          <Card className="flex flex-col items-center gap-4 bg-gradient-to-br from-brand-tint to-secondary-light p-6 md:flex-row md:gap-8">
            <div className="flex-1 space-y-3">
              <Badge>No evaluation round open</Badge>
              <h2 className="text-xl font-semibold text-fg">Nothing to act on yet</h2>
              <div className="rounded-lg border border-brand/25 bg-brand-tint px-4 py-3 text-sm text-fg">
                <b>Your PIP (Performance Improvement Plan) will be set by your manager</b> once leadership decides to evaluate your work. Nothing is needed from you right now.
              </div>
              <p className="text-xs text-muted">PIP stands for Performance Improvement Plan: goals, timelines and check-ins that help you grow.</p>
            </div>
            <StressedAtLaptop />
          </Card>
          <Card className="p-5">
            <Eyebrow>The process</Eyebrow>
            <ol className="mt-3 grid gap-4 md:grid-cols-4">
              {STEPS.map(([t, d], i) => (
                <li key={t} className="flex gap-3">
                  <span className={cx("grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold", i === 0 ? "bg-primary text-on-brand" : "bg-subtle text-muted")}>{i + 1}</span>
                  <div><p className="text-sm font-semibold text-fg">{t}</p><p className="text-xs text-muted">{d}</p></div>
                </li>
              ))}
            </ol>
          </Card>
          <div className="grid gap-4 md:grid-cols-3">
            {LOCKED.map(([t, v]) => (
              <Card key={t} className="space-y-2 p-5"><Eyebrow>{t}</Eyebrow><p className="text-lg font-semibold text-fg">{v}</p><Badge>Locked until evaluation</Badge></Card>
            ))}
          </div>
        </>
      ) : (
        <>
          <Card className="flex flex-col items-center gap-4 bg-gradient-to-br from-brand-tint to-secondary-light p-6 md:flex-row md:gap-8">
            <div className="flex-1 space-y-3">
              <Badge tone={statusTone[pip.status]}>{statusLabel[pip.status]}{isLive(pip.status) ? ` · ends ${dateLabel(pip.end_date)}` : ""}</Badge>
              <p className="text-sm font-semibold text-brand-fg">{pipTitle(pip)}</p>
              <h2 className="text-xl font-semibold text-fg">{pip.status === "awaiting_acceptance" ? "Please review and accept your PIP" : pip.status === "completed" ? "Your PIP is complete" : "Your PIP is in progress"}</h2>
              <p className="text-sm text-fg-secondary">
                Set by {managerName} · runs {dateLabel(pip.start_date)} to {dateLabel(pip.end_date)}.
                {pip.status === "awaiting_acceptance"
                  ? ` Accepting confirms you have read and agree to the plan. Your manager, HR and leadership are notified by email. ${FULL_NAME} means a structured plan with goals, deliverables and check-ins.`
                  : " A PIP is a structured plan with clear goals, deliverables and regular check-ins."}
              </p>
              {pip.status === "awaiting_acceptance" && <AcceptButton id={pip.id} />}
              {pip.accepted_at && (
                <div className="flex flex-wrap gap-2">
                  <Link href={`/pip/${pip.id}`} className={buttonClass({ size: "sm" })}>Open plan and notes</Link>
                  <Link href={`/pip/${pip.id}/agreement`} className={buttonClass({ size: "sm", variant: "secondary" })}>Download agreement</Link>
                </div>
              )}
            </div>
            <StressedAtLaptop />
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <Eyebrow>Goals</Eyebrow>
              {goals.map((x) => (
                <div key={x.id} className="mt-2 flex items-center justify-between gap-3 border-t border-line-subtle pt-2">
                  <span className="text-sm font-medium text-fg">{x.text}</span>{pip.accepted_at && <Badge tone={itemTone[x.status]}>{itemLabel[x.status]}</Badge>}
                </div>
              ))}
            </Card>
            <Card className="p-5">
              <Eyebrow>Deliverables</Eyebrow>
              {dels.length === 0 && <p className="mt-2 text-sm text-muted">None set.</p>}
              {dels.map((x) => (
                <div key={x.id} className="mt-2 flex items-start justify-between gap-3 border-t border-line-subtle pt-2">
                  <div><p className="text-sm font-medium text-fg">{x.name}</p><p className="text-xs text-muted">{[x.description, x.due_date ? `Due ${dateLabel(x.due_date)}` : ""].filter(Boolean).join(" · ")}</p></div>
                  {pip.accepted_at && <Badge tone={itemTone[x.status]}>{itemLabel[x.status]}</Badge>}
                </div>
              ))}
            </Card>
          </div>
          {pip.status !== "completed" && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="p-5"><Eyebrow>Raise a concern</Eyebrow>
                <p className="mb-3 mt-2 text-sm text-muted">Tell us if something is affecting your work, such as a medical or personal matter. It goes to your manager first, then leadership.</p>
                <ConcernForm />
              </Card>
              <Card className="p-5"><Eyebrow>Your concerns</Eyebrow>
                {concerns.length === 0 && <p className="mt-2 text-sm text-muted">Nothing raised yet.</p>}
                {concerns.map((c) => (
                  <div key={c.id} className="mt-2 border-t border-line-subtle pt-2">
                    <div className="flex items-center justify-between gap-3"><b className="text-sm text-fg">{concernLabel[c.kind]} · {when(c.created_at)}</b><Badge tone={concernTone[c.status]}>{concernStatusLabel[c.status]}</Badge></div>
                    {c.manager_note && <p className="mt-1 text-xs text-muted">Manager note: &quot;{c.manager_note}&quot;</p>}
                    {c.leadership_note && <p className="mt-1 text-xs text-muted">Leadership note: &quot;{c.leadership_note}&quot;</p>}
                  </div>
                ))}
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );

  // ---- Manager section ----
  const manager = isManager && (
    <div className="mb-8 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">{tabLink("/pip", "PIPs", !showConcerns)}{tabLink("/pip?tab=concerns", "Concerns", showConcerns, pending.length)}</div>
        <Link href="/pip/new" className={buttonClass()}>+ Create PIP</Link>
      </div>
      {!showConcerns ? (
        <Card className="p-5">
          <Eyebrow>Your team&apos;s PIPs</Eyebrow>
          {team.length === 0 && <p className="mt-2 text-sm text-muted">No PIPs yet. Use Create PIP to start one for a direct report.</p>}
          {team.map((p) => (
            <Link key={p.id} href={`/pip/${p.id}`} className="mt-2 flex items-center justify-between gap-3 border-t border-line-subtle pt-2 hover:bg-hover">
              <span className="text-sm font-medium text-fg">{pipTitle(p)} <span className="text-xs text-muted">· {p.employee} · {pipRef(p.number)} · ends {dateLabel(p.end_date)}</span></span>
              <Badge tone={statusTone[p.status]}>{statusLabel[p.status]}</Badge>
            </Link>
          ))}
        </Card>
      ) : (
        <Card className="p-5">
          <Eyebrow>Needs your decision</Eyebrow>
          {pending.length === 0 && <p className="mt-2 text-sm text-muted">Nothing waiting.</p>}
          {pending.map((c) => (
            <div key={c.id} className="mt-2 border-t border-line-subtle pt-3">
              <div className="flex items-center justify-between gap-3"><b className="text-sm text-fg">{c.employee} · {concernLabel[c.kind]} · {when(c.created_at)}</b><Badge tone="warning">Pending</Badge></div>
              <p className="mt-1 text-sm text-fg-secondary">&quot;{c.body}&quot;{c.need && <span className="text-muted"> Asks: {c.need}</span>}</p>
              <ConcernDecision id={c.id} by="manager" />
            </div>
          ))}
          <Eyebrow className="mt-5">Decided</Eyebrow>
          {decided.map((c) => (
            <div key={c.id} className="mt-2 flex items-center justify-between gap-3 border-t border-line-subtle pt-2 text-sm text-fg">
              <span>{c.employee} · {concernLabel[c.kind]} · {when(c.created_at)}</span><Badge tone={concernTone[c.status]}>{concernStatusLabel[c.status]}</Badge>
            </div>
          ))}
        </Card>
      )}
    </div>
  );

  return (
    <AppShell title={`${FULL_NAME} & Review`} description={isManager ? "Create and track PIPs for your team." : "Your plan and review cycle"}>
      {manager}
      {isManager && !showConcerns && <Eyebrow className="mb-3">Your own PIP</Eyebrow>}
      {!showConcerns && employee}
    </AppShell>
  );
}
