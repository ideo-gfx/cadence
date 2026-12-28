import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, buttonClass, cx } from "@/components/ui";
import { directory } from "@/lib/directory";
import {
  SETUP_MESSAGE, TABS, expensesNotReady, inr, stateLabel, stateTone, toClaim,
  type Claim, type ExpenseTab,
} from "@/lib/expenses";
import { canReviewDays, createClient, getProfile } from "@/lib/supabase/server";
import { formatDay, teamToday } from "@/lib/workday";
import { LimitsForm, PayPanel } from "./forms";
import type { ExpenseCategory } from "@/lib/expenses";

const tabLabel: Record<ExpenseTab, string> = { mine: "My expenses", review: "To review", pay: "Reimbursements", all: "All claims" };

function Kpi({ value, label, tone }: { value: string; label: string; tone?: string }) {
  return (
    <Card className="min-w-36 flex-1 p-4">
      <div className={cx("text-2xl font-semibold", tone)}>{value}</div>
      <div className="mt-1 text-xs text-muted">{label}</div>
    </Card>
  );
}

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  const canPay = profile.is_admin || profile.is_hr;
  const seesAll = canPay || profile.role === "executive";
  const reviewer = canReviewDays(profile);
  const tabs = TABS.filter((t) => t === "mine" || (t === "review" && reviewer) || (t === "pay" && canPay) || (t === "all" && seesAll));
  const { tab: asked } = await searchParams;
  const tab = (tabs as readonly string[]).includes(asked ?? "") ? (asked as ExpenseTab) : "mine";

  const supabase = await createClient();
  const [{ data: claimData, error }, { data: people }] = await Promise.all([
    supabase.from("expense_claims").select("*").order("created_at", { ascending: false }).limit(500),
    directory().then((data) => ({ data })),
  ]);
  if (expensesNotReady(error)) {
    return (
      <AppShell title="Expenses" description="Claim money you spent for work.">
        <EmptyState title="Expenses aren't switched on yet">{SETUP_MESSAGE}</EmptyState>
      </AppShell>
    );
  }
  const claims: Claim[] = (claimData ?? []).map(toClaim);
  const person = new Map((people ?? []).map((p) => [p.id as string, { name: (p.full_name as string) || (p.email as string), manager: p.manager_id as string | null }]));
  const name = (id: string) => person.get(id)?.name ?? "Someone";

  const mine = claims.filter((c) => c.user_id === profile.id);
  const mineIn = (...s: Claim["state"][]) => mine.filter((c) => s.includes(c.state));
  const sumOf = (xs: Claim[]) => xs.reduce((a, c) => a + c.total, 0);
  const thisYear = teamToday().slice(0, 4);
  const toReview = claims.filter((c) => {
    if (c.state !== "pending" || c.user_id === profile.id) return false;
    const m = person.get(c.user_id)?.manager;
    return !!m && (m === profile.id || profile.backup_for.includes(m));
  });
  const toPay = claims.filter((c) => c.state === "approved" && c.user_id !== profile.id);

  let list: Claim[] = mine;
  if (tab === "review") list = toReview;
  if (tab === "pay") list = toPay;
  if (tab === "all") list = claims;

  // Bank details for the payout list (HR and admins read them under migration 0019).
  let bankOf = new Map<string, string>();
  const limits: Partial<Record<ExpenseCategory, number | null>> = {};
  if (tab === "pay") {
    const [{ data: banks }, { data: lim }] = await Promise.all([
      supabase.from("bank_details").select("user_id, bank_name, account_number"),
      supabase.from("expense_limits").select("category, monthly_limit"),
    ]);
    bankOf = new Map((banks ?? []).map((b) => [b.user_id as string, b.bank_name ? `${b.bank_name} ••${String(b.account_number).slice(-4)}` : "No bank details"]));
    for (const l of lim ?? []) limits[l.category as ExpenseCategory] = l.monthly_limit == null ? null : Number(l.monthly_limit);
  }
  const paidThisMonth = claims.filter((c) => c.state === "paid" && (c.paid_on ?? "").startsWith(teamToday().slice(0, 7)));

  return (
    <AppShell
      title="Expenses"
      description="Claim money you spent for work. Add a receipt, your manager approves, HR pays it back."
      actions={<Link href="/expenses/new" className={buttonClass({})}>+ New claim</Link>}
    >
      {tab === "mine" && (
        <div className="mb-6 flex flex-wrap gap-3">
          <Kpi value={inr(sumOf(mineIn("pending")))} label="Waiting for approval" />
          <Kpi value={inr(sumOf(mineIn("approved")))} label="Approved, to be paid" />
          <Kpi value={inr(sumOf(mine.filter((c) => c.state === "paid" && (c.paid_on ?? "").startsWith(thisYear))))} label="Paid this year" />
          <Kpi value={String(mineIn("changes").length)} label="Need your changes" tone={mineIn("changes").length ? "text-brand-fg" : undefined} />
        </div>
      )}
      {tab === "pay" && (
        <div className="mb-6 flex flex-wrap gap-3">
          <Kpi value={inr(sumOf(toPay))} label={`Ready to pay · ${toPay.length} claim${toPay.length === 1 ? "" : "s"}`} />
          <Kpi value={inr(sumOf(paidThisMonth))} label="Paid this month" />
        </div>
      )}

      <div className="mb-4 flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Link
            key={t}
            href={t === "mine" ? "/expenses" : `/expenses?tab=${t}`}
            className={cx("rounded-full border px-4 py-1.5 text-sm", t === tab ? "border-transparent bg-primary-light font-medium text-brand-fg" : "border-line-subtle text-muted hover:bg-hover")}
          >
            {tabLabel[t]}
            {t === "review" && toReview.length > 0 && ` · ${toReview.length}`}
            {t === "pay" && toPay.length > 0 && ` · ${toPay.length}`}
          </Link>
        ))}
      </div>

      {tab === "pay" ? (
        toPay.length === 0 ? (
          <EmptyState title="Nothing to pay">Approved claims show up here.</EmptyState>
        ) : (
          <PayPanel today={teamToday()} rows={toPay.map((c) => ({ id: c.id, person: name(c.user_id), title: c.title, total: c.total, bank: bankOf.get(c.user_id) ?? "No bank details" }))} />
        )
      ) : list.length === 0 ? (
        <EmptyState title={tab === "review" ? "Nothing waiting for you" : "No claims yet"}>{tab === "mine" ? "Press New claim to add your first expense." : "They will show up here."}</EmptyState>
      ) : (
        <Card className="overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line-subtle text-2xs uppercase tracking-wide text-muted">
              <tr>
                <th className="p-3">Date</th>
                {tab !== "mine" && <th className="p-3">Person</th>}
                <th className="p-3">Claim</th>
                <th className="p-3 text-right">Amount</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className="border-b border-line-subtle last:border-0 hover:bg-hover">
                  <td className="p-3 text-muted">{formatDay((c.submitted_at ?? c.created_at).slice(0, 10), { day: "numeric", month: "short" })}</td>
                  {tab !== "mine" && <td className="p-3 text-fg">{name(c.user_id)}</td>}
                  <td className="p-3"><Link className="text-fg hover:underline" href={`/expenses/${c.id}`}>{c.title}</Link></td>
                  <td className="p-3 text-right text-fg">{inr(c.total)}</td>
                  <td className="p-3"><Badge tone={stateTone[c.state]}>{c.state === "paid" && c.paid_on ? `Paid ${formatDay(c.paid_on, { day: "numeric", month: "short" })}` : stateLabel[c.state]}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === "pay" && (
        <div className="mt-8 space-y-3">
          <h2 className="text-lg font-semibold text-fg">Monthly limits</h2>
          <p className="text-sm text-muted">Optional. People can still claim over a limit, but their manager sees a warning. Leave empty for no limit.</p>
          <LimitsForm limits={limits} />
        </div>
      )}
    </AppShell>
  );
}
