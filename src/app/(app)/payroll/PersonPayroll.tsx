import { Badge, Card, EmptyState, Eyebrow, buttonClass, cx } from "@/components/ui";
import { monthLabel, monthOf, shiftMonth } from "@/lib/attendance";
import { loadPerson, payslipPassword, rupees, totalsOf, kindLabel, type PayItem, type Payslip } from "@/lib/payroll";
import { createClient, type Profile } from "@/lib/supabase/server";
import { teamToday } from "@/lib/workday";
import { BankLogo } from "./BankLogo";
import { BankForm, LopEditor, PayItemForm, RemoveItemButton, RowDisburse } from "./forms";

const maskAccount = (n: string) => (n.length > 4 ? "•••• •••• " + n.slice(-4) : n);

/** One person's pay: structure, bank, payslips. `editable` is true for HR and admins only. */
export async function PersonPayroll({ userId, editable, own }: { userId: string; editable: boolean; own: boolean }) {
  const supabase = await createClient();
  const d = await loadPerson(supabase, userId);
  if (!d.ready) {
    return (
      <EmptyState title="Payroll isn't switched on yet">
        Run supabase/migrations/0019_payroll.sql once in the Supabase SQL Editor, then refresh this page.
      </EmptyState>
    );
  }
  const person = d.person as Profile;
  const t = totalsOf(d.items);
  const password = payslipPassword(person);
  const slipOf = new Map(d.payslips.map((s) => [s.month.slice(0, 7), s]));
  const thisMonth = monthOf(teamToday());
  const joined = person.joined_on?.slice(0, 7);
  const months: string[] = [];
  for (let i = 0; i < 12; i++) {
    const m = shiftMonth(thisMonth, -i);
    if (joined && m < joined) break;
    months.push(m);
  }
  const group = (kind: PayItem["kind"]) => d.items.filter((i) => i.kind === kind);

  return (
    <div className="grid gap-8">
      <section>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Annual fixed pay" value={rupees(t.fixed)} sub={`${rupees(t.fixed / 12)} a month`} />
          <Stat label="Annual variable pay" value={rupees(t.variable)} />
          <Stat label="Annual deductions" value={rupees(t.deductions)} sub={`${rupees(t.deductions / 12)} a month`} />
          <Stat label="Estimated take-home" value={rupees(t.net)} sub="a year, fixed + variable − deductions" strong />
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div>
          <Eyebrow>Pay structure</Eyebrow>
          <Card className="mt-3 overflow-hidden">
            {d.items.length === 0 ? (
              <p className="p-5 text-sm text-muted">
                {own ? "HR hasn't added your pay structure yet." : "No pay lines yet. Add the first one below."}
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line-subtle text-left text-xs text-muted">
                    <th className="px-4 py-2.5 font-medium">Component</th>
                    <th className="px-4 py-2.5 font-medium">Type</th>
                    <th className="px-4 py-2.5 text-right font-medium">Per year</th>
                    <th className="px-4 py-2.5 text-right font-medium">Per month</th>
                    {editable && <th className="w-24" />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {(["earning", "variable", "deduction"] as const).flatMap((k) =>
                    group(k).map((i) => (
                      <tr key={i.id}>
                        <td className="px-4 py-3 font-medium text-fg">{i.name}</td>
                        <td className="px-4 py-3"><Badge tone={k === "deduction" ? "secondary" : k === "variable" ? "primary" : "neutral"}>{kindLabel[k]}</Badge></td>
                        <td className="px-4 py-3 text-right tabular-nums">{k === "deduction" ? "−" : ""}{rupees(i.annual_amount)}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-muted">{k === "variable" ? "paid when earned" : rupees(i.annual_amount / 12)}</td>
                        {editable && <td className="px-2 text-right"><RemoveItemButton id={i.id} userId={userId} /></td>}
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            )}
            {editable && <div className="border-t border-line-subtle p-4"><PayItemForm userId={userId} /></div>}
          </Card>
        </div>

        <div>
          <Eyebrow>Bank account</Eyebrow>
          {editable ? (
            <Card className="mt-3 p-4"><BankForm userId={userId} bank={d.bank} holder={person.full_name} /></Card>
          ) : d.bank ? (
            <Card className="mt-3 p-5">
              <div className="flex items-center gap-3">
                <BankLogo name={d.bank.bank_name} />
                <div className="min-w-0">
                  <p className="truncate font-semibold text-fg">{d.bank.bank_name}</p>
                  <p className="text-xs text-muted">{d.bank.account_type} account{d.bank.branch ? ` · ${d.bank.branch}` : ""}</p>
                </div>
              </div>
              <dl className="mt-5 grid gap-3 text-sm">
                <Row k="Account holder" v={d.bank.account_holder || person.full_name} />
                <Row k="Account number" v={maskAccount(d.bank.account_number)} mono />
                <Row k="IFSC code" v={d.bank.ifsc} mono />
              </dl>
            </Card>
          ) : (
            <Card className="mt-3 p-5 text-sm text-muted">{own ? "HR hasn't added your bank details yet." : "No bank details yet."}</Card>
          )}
          {own && <p className="mt-2 text-xs text-muted">Viewing only. To change these, ask HR.</p>}
        </div>
      </section>

      <section>
        <div className="flex flex-wrap items-baseline gap-3">
          <Eyebrow>Payslips</Eyebrow>
          <span className="text-xs text-muted">
            {password
              ? own
                ? "Each PDF opens with your Employee ID followed by your joining month and year (MMYY)."
                : "PDF password: Employee ID + joining MMYY."
              : "Needs an Employee ID and joining date (HR sets these on People) before a PDF can be made."}
          </span>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {months.map((m) => (
            <SlipCard key={m} month={m} slip={slipOf.get(m)} own={own} editable={editable} userId={userId} canPdf={!!password} />
          ))}
        </div>
      </section>
    </div>
  );
}

function SlipCard({ month, slip, own, editable, userId, canPdf }: { month: string; slip?: Payslip; own: boolean; editable: boolean; userId: string; canPdf: boolean }) {
  const paid = !!slip?.disbursed_at;
  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between">
        <p className="font-semibold text-fg">{monthLabel(month)}</p>
        <Badge tone={paid ? "success" : "secondary"}>{paid ? "Disbursed" : slip && !own ? "Draft" : "Pending"}</Badge>
      </div>
      {paid && slip ? (
        <>
          <div>
            <p className="text-xs text-muted">Net pay</p>
            <p className="text-xl font-semibold tabular-nums text-fg">{rupees(slip.net)}</p>
          </div>
          {canPdf ? (
            <a href={`/payroll/payslip/${slip.id}`} className={buttonClass({ variant: "secondary", size: "sm" })}>Download payslip (PDF)</a>
          ) : (
            <p className="text-xs text-muted">PDF unavailable until Employee ID and joining date are set.</p>
          )}
        </>
      ) : own ? (
        <p className="rounded-lg bg-subtle px-3 py-2.5 text-sm text-fg-secondary">Salary disbursement under process</p>
      ) : slip ? (
        <>
          <div>
            <p className="text-xs text-muted">Net pay (draft) · {slip.working_days - slip.lop_days} of {slip.working_days} days paid</p>
            <p className="text-xl font-semibold tabular-nums text-fg">{rupees(slip.net)}</p>
          </div>
          {editable && (
            <div className="grid gap-2">
              <p className="text-xs text-muted">Unpaid days (includes days before joining or after leaving)</p>
              <LopEditor slipId={slip.id} userId={userId} lop={slip.lop_days} />
              <RowDisburse month={month} userId={userId} />
            </div>
          )}
        </>
      ) : (
        <p className="text-sm text-muted">Not generated yet.</p>
      )}
    </Card>
  );
}

function Stat({ label, value, sub, strong }: { label: string; value: string; sub?: string; strong?: boolean }) {
  return (
    <Card className="p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className={cx("mt-1 text-2xl font-semibold tabular-nums", strong ? "text-brand-fg" : "text-fg")}>{value}</p>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </Card>
  );
}

function Row({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{k}</dt>
      <dd className={cx("text-right font-medium text-fg", mono && "font-mono tabular-nums")}>{v}</dd>
    </div>
  );
}
