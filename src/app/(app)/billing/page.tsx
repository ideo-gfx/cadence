import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, Eyebrow, buttonClass, cx } from "@/components/ui";
import { isMonth, monthBounds, monthLabel, monthOf, shiftMonth } from "@/lib/attendance";
import {
  BILLING_TABS, BUDGET_WARN, UTILISATION_TARGET, billingTypeLabel, budgetUsed, hoursText, projectValue, rupees, toProject, toUtil, utilisation,
  type BillingTab, type ProjectRowData,
} from "@/lib/billing";
import { canEditProjects, createClient, getProfile } from "@/lib/supabase/server";
import { teamToday } from "@/lib/workday";
import { AddClientForm, TermsForm, type ClientOpt, type Terms } from "./forms";

const tabLabel: Record<BillingTab, string> = { projects: "Projects", clients: "Clients", utilisation: "Utilisation" };

function Bar({ pct, tone, target }: { pct: number; tone: "success" | "warning" | "danger" | "secondary"; target?: number }) {
  const color = { success: "bg-success", warning: "bg-warning", danger: "bg-danger", secondary: "bg-secondary" }[tone];
  return (
    <div className="relative h-2 w-full min-w-28 rounded-full bg-inset">
      <div className={cx("h-full rounded-full", color)} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
      {target !== undefined && <div className="absolute -top-1 -bottom-1 w-0.5 bg-fg" style={{ left: `${target}%` }} />}
    </div>
  );
}

function Kpi({ value, label, tone }: { value: string; label: string; tone?: string }) {
  return (
    <Card className="min-w-36 flex-1 p-4">
      <div className={cx("text-2xl font-semibold", tone)}>{value}</div>
      <div className="mt-1 text-xs text-muted">{label}</div>
    </Card>
  );
}

function statusOf(p: ProjectRowData) {
  const used = budgetUsed(p);
  if (p.billing_type === "internal") return { tone: "neutral" as const, text: "Internal", bar: null };
  if (used === null) return { tone: "neutral" as const, text: "No budget", bar: null };
  if (used > 100) return { tone: "danger" as const, text: `${Math.round(used)}% over`, bar: "danger" as const };
  if (used >= BUDGET_WARN) return { tone: "warning" as const, text: `${Math.round(used)}% used`, bar: "warning" as const };
  return { tone: "success" as const, text: `${Math.round(used)}% used`, bar: "success" as const };
}

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ tab?: string; month?: string }> }) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  const sp = await searchParams;
  const seesProjects = profile.is_admin || profile.role === "manager" || profile.role === "executive" || profile.is_hr;
  const seesMoney = profile.is_admin || profile.role === "manager" || profile.role === "executive";
  const tabs = seesProjects ? BILLING_TABS : (["utilisation"] as const);
  const tab: BillingTab = (tabs as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as BillingTab) : tabs[0];

  const today = teamToday();
  const thisMonth = monthOf(today);
  const month = isMonth(sp.month) && sp.month <= thisMonth ? sp.month : thisMonth;
  const { from, to } = monthBounds(month);
  const href = (t: BillingTab, m = month) => `/billing?tab=${t}&month=${m}`;

  const supabase = await createClient();
  const [{ data: projData, error: projErr }, { data: utilData, error: utilErr }, clientsRes, termsRes] = await Promise.all([
    seesProjects ? supabase.rpc("billing_projects", { p_from: from, p_to: to }) : Promise.resolve({ data: [], error: null }),
    supabase.rpc("billing_utilisation", { p_from: from, p_to: to }),
    seesMoney ? supabase.from("clients").select("id, name").eq("active", true).order("name") : Promise.resolve({ data: [] }),
    seesMoney ? supabase.from("project_billing").select("*") : Promise.resolve({ data: [] }),
  ]);
  const notReady = Boolean(projErr || utilErr);
  const projects = ((projData ?? []) as Record<string, unknown>[]).map(toProject).sort((a, b) => b.total_hours - a.total_hours);
  const people = ((utilData ?? []) as Record<string, unknown>[]).map(toUtil);
  const clients = ((clientsRes.data ?? []) as ClientOpt[]);
  const termsById = new Map(((termsRes.data ?? []) as Terms[]).map((t) => [t.project_id, t]));
  const canEdit = canEditProjects(profile);

  const billable = projects.filter((p) => p.billing_type !== "internal");
  const periodTotal = projects.reduce((s, p) => s + p.period_hours, 0);
  const periodBillable = billable.reduce((s, p) => s + p.period_hours, 0);
  const over = billable.filter((p) => (budgetUsed(p) ?? 0) > 100).length;
  const value = projects.reduce((s, p) => s + (projectValue(p) ?? 0), 0);

  const byClient = new Map<string, ProjectRowData[]>();
  for (const p of projects) byClient.set(p.client ?? "No client", [...(byClient.get(p.client ?? "No client") ?? []), p]);

  const avail = people.reduce((s, u) => s + u.available, 0);
  const bill = people.reduce((s, u) => s + u.billable, 0);

  return (
    <AppShell
      profile={profile}
      title="Billing and utilisation"
      description={`${monthLabel(month)} · submitted and approved hours only`}
      actions={
        seesProjects && !notReady ? (
          <Link href={`/billing/export?tab=${tab}&month=${month}`} className={buttonClass({ variant: "secondary" })} prefetch={false}>
            Export CSV
          </Link>
        ) : undefined
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        {tabs.map((t) => (
          <Link key={t} href={href(t)} className={cx("rounded-lg border px-3 py-1.5 text-sm", t === tab ? "border-primary bg-primary-light text-brand-fg" : "border-line-subtle text-muted hover:text-fg")}>
            {tabLabel[t]}
          </Link>
        ))}
        <div className="ml-auto flex items-center gap-2 text-sm">
          <Link href={href(tab, shiftMonth(month, -1))} className="rounded-lg border border-line-subtle px-3 py-1.5 text-muted hover:text-fg">‹</Link>
          <span className="min-w-28 text-center">{monthLabel(month)}</span>
          {month < thisMonth ? (
            <Link href={href(tab, shiftMonth(month, 1))} className="rounded-lg border border-line-subtle px-3 py-1.5 text-muted hover:text-fg">›</Link>
          ) : (
            <span className="rounded-lg border border-line-subtle px-3 py-1.5 text-disabled">›</span>
          )}
        </div>
      </div>

      {notReady ? (
        <div className="mt-6"><EmptyState title="Billing isn’t set up yet">Run migration 0025_billing_utilisation.sql in Supabase, then reload.</EmptyState></div>
      ) : tab === "projects" ? (
        <>
          <div className="mt-6 flex flex-wrap gap-3">
            <Kpi value={hoursText(periodTotal)} label="Hours this month" />
            <Kpi value={hoursText(periodBillable)} label="Billable" />
            <Kpi value={periodTotal ? `${((periodBillable / periodTotal) * 100).toFixed(1)}%` : "-"} label="Billable share" />
            {seesMoney && <Kpi value={rupees(value)} label="Billed value" />}
            <Kpi value={String(over)} label="Over budget" tone={over ? "text-danger" : undefined} />
          </div>
          <Card className="mt-6 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line-subtle text-left text-2xs uppercase tracking-wider text-muted">
                  <th className="p-3">Project</th><th className="p-3">Client</th><th className="p-3">Type</th>
                  <th className="p-3 text-right">Hours (total / budget)</th><th className="p-3">Budget</th>
                  {seesMoney && <th className="p-3 text-right">Value</th>}<th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => {
                  const s = statusOf(p);
                  const used = budgetUsed(p);
                  const t = termsById.get(p.project_id);
                  return (
                    <tr key={p.project_id} className={cx("border-b border-line-subtle align-top", !p.active && "opacity-60")}>
                      <td className="p-3 font-medium">
                        {p.project}
                        {canEdit && seesMoney && (
                          <details className="mt-1 font-normal">
                            <summary className="cursor-pointer text-xs text-brand-fg">Edit terms</summary>
                            <div className="mt-3 w-[min(56rem,80vw)]">
                              <TermsForm
                                clients={clients}
                                terms={t ?? { project_id: p.project_id, client_id: null, billing_type: "internal", budget_hours: null, budget_amount: null, rate: null, starts_on: null, ends_on: null }}
                              />
                            </div>
                          </details>
                        )}
                      </td>
                      <td className="p-3">{p.client ?? "-"}</td>
                      <td className="p-3">{billingTypeLabel[p.billing_type]}</td>
                      <td className="p-3 text-right">{p.budget_hours ? `${hoursText(p.total_hours)} / ${hoursText(p.budget_hours)}` : hoursText(p.total_hours)}</td>
                      <td className="p-3 w-48">{s.bar && used !== null ? <Bar pct={used} tone={s.bar} /> : <span className="text-muted">{p.billing_type === "internal" ? "no budget" : "not set"}</span>}</td>
                      {seesMoney && <td className="p-3 text-right">{rupees(projectValue(p))}</td>}
                      <td className="p-3"><Badge tone={s.tone}>{s.text}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {projects.length === 0 && <div className="p-6"><EmptyState title="No projects yet">Add projects first, then set their billing terms here.</EmptyState></div>}
          </Card>
          <p className="mt-3 text-xs text-muted">
            Amber from {BUDGET_WARN}% of the hours budget, red over 100%. Hours are all-time for the budget bar. Value: hourly = this month’s hours x rate; fixed = fee in proportion to hours used.
            Projects with no terms count as non-billable.
          </p>
        </>
      ) : tab === "clients" ? (
        <>
          {canEdit && (
            <section className="mt-6">
              <Eyebrow>Add a client</Eyebrow>
              <Card className="mt-3 p-5"><AddClientForm /></Card>
            </section>
          )}
          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            {[...byClient.entries()].map(([name, list]) => {
              const hrs = list.reduce((s, p) => s + p.total_hours, 0);
              const bud = list.reduce((s, p) => s + (p.budget_hours ?? 0), 0);
              const pct = bud ? (hrs / bud) * 100 : null;
              return (
                <Card key={name} className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-semibold">{name}</div>
                      <div className="text-xs text-muted">{list.length} project{list.length === 1 ? "" : "s"}</div>
                    </div>
                    {seesMoney && <div className="text-right text-sm">{rupees(list.reduce((s, p) => s + (projectValue(p) ?? 0), 0))}</div>}
                  </div>
                  {pct !== null && <div className="mt-3"><Bar pct={pct} tone={pct > 100 ? "danger" : pct >= BUDGET_WARN ? "warning" : "success"} /></div>}
                  <ul className="mt-3 divide-y divide-line-subtle text-sm">
                    {list.map((p) => (
                      <li key={p.project_id} className="flex justify-between py-2">
                        <span>{p.project}</span>
                        <span className="text-muted">{p.budget_hours ? `${hoursText(p.total_hours)} / ${hoursText(p.budget_hours)}` : hoursText(p.total_hours)}</span>
                      </li>
                    ))}
                  </ul>
                </Card>
              );
            })}
          </div>
          {byClient.size === 0 && <div className="mt-6"><EmptyState title="No clients yet">Add a client, then pick it in a project’s terms.</EmptyState></div>}
        </>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap gap-3">
            <Kpi value={avail ? `${((bill / avail) * 100).toFixed(0)}%` : "-"} label={`Utilisation (target ${UTILISATION_TARGET}%)`} />
            <Kpi value={hoursText(bill)} label="Billable hours" />
            <Kpi value={hoursText(people.reduce((s, u) => s + u.non_billable, 0))} label="Non-billable hours" />
            <Kpi value={hoursText(avail)} label="Available hours" />
          </div>
          <Card className="mt-6 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line-subtle text-left text-2xs uppercase tracking-wider text-muted">
                  <th className="p-3">Person</th><th className="p-3 text-right">Available</th><th className="p-3 text-right">Billable</th>
                  <th className="p-3 text-right">Non-billable</th><th className="p-3 w-60">Utilisation (target {UTILISATION_TARGET}%)</th><th className="p-3"></th>
                </tr>
              </thead>
              <tbody>
                {people.map((u) => {
                  const pct = utilisation(u);
                  const tone = pct >= UTILISATION_TARGET ? "success" : pct >= UTILISATION_TARGET - 10 ? "warning" : "danger";
                  return (
                    <tr key={u.user_id} className="border-b border-line-subtle">
                      <td className="p-3 font-medium">{u.name}</td>
                      <td className="p-3 text-right">{hoursText(u.available)}</td>
                      <td className="p-3 text-right">{hoursText(u.billable)}</td>
                      <td className="p-3 text-right">{hoursText(u.non_billable)}</td>
                      <td className="p-3"><Bar pct={pct} tone={tone} target={UTILISATION_TARGET} /></td>
                      <td className="p-3"><Badge tone={tone}>{Math.round(pct)}%</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {people.length === 0 && <div className="p-6"><EmptyState title="No one to show">Nobody has hours in this month yet.</EmptyState></div>}
          </Card>
          <p className="mt-3 text-xs text-muted">
            Available = working days so far x 8 h, minus holidays and leave. {seesProjects ? "" : "You see only your own row. "}Rupee values are never shown to HR or employees.
          </p>
        </>
      )}
    </AppShell>
  );
}
