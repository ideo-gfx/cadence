import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, Icon } from "@/components/ui";
import { isMonth, monthLabel, monthOf, shiftMonth } from "@/lib/attendance";
import { loadSheet, rupees, totalsOf, type PayItem } from "@/lib/payroll";
import { createClient, getProfile } from "@/lib/supabase/server";
import { teamToday } from "@/lib/workday";
import { MonthActions, RowDisburse } from "./forms";
import { PersonPayroll } from "./PersonPayroll";

export default async function PayrollPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  const sees = profile.is_admin || profile.is_hr || profile.role === "executive";
  const edits = profile.is_admin || profile.is_hr;

  // Everyone else sees only their own pay, read-only.
  if (!sees) {
    return (
      <AppShell title="Payroll" description="Your pay, bank details and payslips. View only.">
        <PersonPayroll userId={profile.id} editable={false} own />
      </AppShell>
    );
  }

  const { month: asked } = await searchParams;
  const thisMonth = monthOf(teamToday());
  const month = isMonth(asked) && asked <= thisMonth ? asked : thisMonth;
  const supabase = await createClient();
  const sheet = await loadSheet(supabase, month);
  if (!sheet.ready) {
    return (
      <AppShell title="Payroll">
        <EmptyState title="Payroll isn't switched on yet">
          Run supabase/migrations/0019_payroll.sql once in the Supabase SQL Editor, then refresh this page.
        </EmptyState>
      </AppShell>
    );
  }
  const itemsOf = (id: string) => sheet.items.filter((i) => i.user_id === id) as PayItem[];
  const slipOf = new Map(sheet.slips.map((s) => [s.user_id, s]));
  const drafts = sheet.slips.filter((s) => !s.disbursed_at).length;
  const disbursed = sheet.slips.filter((s) => s.disbursed_at);
  const netTotal = sheet.slips.reduce((n, s) => n + s.net, 0);
  const withPay = sheet.people.filter((p) => itemsOf(p.id).length > 0).length;

  return (
    <AppShell
      title="Payroll"
      description={`${monthLabel(month)}. ${edits ? "Generate payslips, then mark them disbursed." : "View only."}`}
      actions={edits ? <MonthActions month={month} drafts={drafts} total={sheet.slips.length} /> : undefined}
    >
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Link href={`/payroll?month=${shiftMonth(month, -1)}`} className="rounded-lg px-3 py-1.5 text-sm text-fg-secondary hover:bg-hover"><Icon name="arrow-left" size={16} className="mr-1 inline align-[-3px]" />{monthLabel(shiftMonth(month, -1))}</Link>
        {month < thisMonth && (
          <Link href={`/payroll?month=${shiftMonth(month, 1)}`} className="rounded-lg px-3 py-1.5 text-sm text-fg-secondary hover:bg-hover">{monthLabel(shiftMonth(month, 1))}<Icon name="arrow-right" size={16} className="ml-1 inline align-[-3px]" /></Link>
        )}
        <Link href="/payroll/me" className="ml-auto rounded-lg px-3 py-1.5 text-sm text-brand-fg hover:bg-hover">My payroll<Icon name="arrow-right" size={16} className="ml-1 inline align-[-3px]" /></Link>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="People with a pay structure" value={`${withPay} of ${sheet.people.length}`} />
        <Stat label="Payslips drafted" value={String(sheet.slips.length)} />
        <Stat label="Disbursed" value={`${disbursed.length} of ${sheet.slips.length}`} />
        <Stat label="Net pay this month" value={rupees(netTotal)} />
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[46rem] text-sm">
          <thead>
            <tr className="border-b border-line-subtle text-left text-xs text-muted">
              <th className="px-4 py-3 font-medium">Person</th>
              <th className="px-4 py-3 text-right font-medium">Annual fixed</th>
              <th className="px-4 py-3 text-right font-medium">Variable</th>
              <th className="px-4 py-3 text-right font-medium">Deductions</th>
              <th className="px-4 py-3 text-right font-medium">Unpaid days</th>
              <th className="px-4 py-3 text-right font-medium">Net this month</th>
              <th className="px-4 py-3 font-medium">Status</th>
              {edits && <th className="w-36" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {sheet.people.map((p) => {
              const t = totalsOf(itemsOf(p.id));
              const s = slipOf.get(p.id);
              return (
                <tr key={p.id} className="hover:bg-hover/50">
                  <td className="px-4 py-3">
                    <Link href={`/payroll/${p.id}`} className="font-medium text-fg hover:underline">{p.full_name || p.email}</Link>
                    <p className="text-xs text-muted">{[p.employee_code, p.designation].filter(Boolean).join(" · ") || "No employee details yet"}</p>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{itemsOf(p.id).length ? rupees(t.fixed) : "—"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{itemsOf(p.id).length ? rupees(t.variable) : "—"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{itemsOf(p.id).length ? rupees(t.deductions) : "—"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{s ? s.lop_days : "—"}</td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{s ? rupees(s.net) : "—"}</td>
                  <td className="px-4 py-3">
                    {s?.disbursed_at ? <Badge tone="success">Disbursed</Badge> : s ? <Badge tone="secondary">Draft</Badge> : <Badge>{itemsOf(p.id).length ? "Not generated" : "No pay set"}</Badge>}
                  </td>
                  {edits && <td className="px-2 text-right">{s && !s.disbursed_at && <RowDisburse month={month} userId={p.id} />}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <p className="mt-2 text-xs text-muted">
        Payslips are drafts until marked disbursed; employees see &ldquo;Salary disbursement under process&rdquo; until then. Pay amounts are visible to HR, admins and leadership only.
      </p>
    </AppShell>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-fg">{value}</p>
    </Card>
  );
}
