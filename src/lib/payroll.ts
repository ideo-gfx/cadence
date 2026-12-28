import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "@/lib/supabase/server";

export type PayKind = "earning" | "variable" | "deduction";
export type PayItem = { id: string; user_id: string; kind: PayKind; name: string; annual_amount: number; sort: number };
export type Line = { name: string; amount: number };
export type Bank = {
  user_id: string;
  account_holder: string;
  account_number: string;
  bank_name: string;
  ifsc: string;
  branch: string;
  account_type: string;
};
export type Payslip = {
  id: string;
  user_id: string;
  month: string; // YYYY-MM-01
  working_days: number;
  lop_days: number;
  earnings: Line[];
  deductions: Line[];
  gross: number;
  total_deduction: number;
  net: number;
  disbursed_at: string | null;
};

export const kindLabel: Record<PayKind, string> = { earning: "Fixed pay", variable: "Variable pay", deduction: "Deduction" };

const MISSING = /relation .* does not exist|schema cache|Could not find the table/i;
/** True while migration 0019 has not been run. */
export const payrollNotReady = (e: { message?: string } | null | undefined) => !!e && MISSING.test(e.message ?? "");

export const rupees = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.round(n));

export const sum = (items: { annual_amount: number }[]) => items.reduce((s, i) => s + Number(i.annual_amount), 0);

export function totalsOf(items: PayItem[]) {
  const fixed = sum(items.filter((i) => i.kind === "earning"));
  const variable = sum(items.filter((i) => i.kind === "variable"));
  const deductions = sum(items.filter((i) => i.kind === "deduction"));
  return { fixed, variable, deductions, net: fixed + variable - deductions };
}

/** The password on a person's payslip PDFs: employee ID, then joining month and year as MMYY. */
export function payslipPassword(p: Pick<Profile, "employee_code" | "joined_on">): string | null {
  const code = (p.employee_code ?? "").trim();
  const joined = p.joined_on ?? "";
  if (!code || !/^\d{4}-\d{2}-\d{2}$/.test(joined)) return null;
  return `${code}${joined.slice(5, 7)}${joined.slice(2, 4)}`;
}

/**
 * One month's payslip from the yearly structure: fixed pay and deductions are a
 * twelfth each month; fixed pay is cut for loss-of-pay days. Variable pay is
 * paid out when HR adds it, so it is left to the monthly twelfth only if listed.
 */
export function buildPayslip(items: PayItem[], workingDays: number, lopDays: number) {
  const factor = workingDays > 0 ? Math.max(0, workingDays - lopDays) / workingDays : 1;
  const r = (n: number) => Math.round(n * 100) / 100;
  const earnings: Line[] = items
    .filter((i) => i.kind !== "deduction")
    .map((i) => ({ name: i.name, amount: r((Number(i.annual_amount) / 12) * (i.kind === "earning" ? factor : 1)) }));
  const deductions: Line[] = items
    .filter((i) => i.kind === "deduction")
    .map((i) => ({ name: i.name, amount: r(Number(i.annual_amount) / 12) }));
  const gross = r(earnings.reduce((s, l) => s + l.amount, 0));
  const total = r(deductions.reduce((s, l) => s + l.amount, 0));
  return { earnings, deductions, gross, total_deduction: total, net: r(gross - total) };
}

export const monthKey = (iso: string) => iso.slice(0, 7);
export const firstOf = (month: string) => `${month}-01`;

// ---- Loaders (RLS decides what each viewer actually gets) ----

export async function loadPerson(supabase: SupabaseClient, userId: string) {
  const [items, bank, slips, person] = await Promise.all([
    supabase.from("pay_items").select("*").eq("user_id", userId).order("sort").order("created_at"),
    supabase.from("bank_details").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("payslips").select("*").eq("user_id", userId).order("month", { ascending: false }),
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
  ]);
  const err = items.error ?? slips.error ?? bank.error;
  return {
    ready: !payrollNotReady(err),
    person: (person.data ?? null) as Profile | null,
    items: ((items.data ?? []) as PayItem[]).map((i) => ({ ...i, annual_amount: Number(i.annual_amount) })),
    bank: (bank.data ?? null) as Bank | null,
    payslips: ((slips.data ?? []) as Payslip[]).map((s) => ({
      ...s,
      working_days: Number(s.working_days),
      lop_days: Number(s.lop_days),
      gross: Number(s.gross),
      total_deduction: Number(s.total_deduction),
      net: Number(s.net),
    })),
  };
}

export async function loadSheet(supabase: SupabaseClient, month: string) {
  const [people, items, slips] = await Promise.all([
    // Leavers stay in the months they have a payslip for, so it can be checked.
    supabase.from("profiles").select("*").order("full_name"),
    supabase.from("pay_items").select("user_id, kind, annual_amount"),
    supabase.from("payslips").select("*").eq("month", firstOf(month)),
  ]);
  return {
    ready: !payrollNotReady(items.error ?? slips.error),
    people: ((people.data ?? []) as Profile[]).filter((p) => p.active || (slips.data ?? []).some((s) => s.user_id === p.id)),
    items: ((items.data ?? []) as PayItem[]).map((i) => ({ ...i, annual_amount: Number(i.annual_amount) })),
    slips: ((slips.data ?? []) as Payslip[]).map((s) => ({ ...s, lop_days: Number(s.lop_days), net: Number(s.net), gross: Number(s.gross) })),
  };
}

/**
 * Days unpaid because the person wasn't employed yet, or had already left, plus
 * their unpaid leave. Null when they weren't employed at all that month.
 * `working` is every working day of the month.
 */
export function unpaidDays(
  working: string[],
  person: { joined_on?: string | null; last_working_day?: string | null },
  unpaidLeave: number,
) {
  const { joined_on: from, last_working_day: to } = person;
  const employed = working.filter((d) => (!from || d >= from) && (!to || d <= to)).length;
  if (employed === 0 && working.length > 0) return null;
  return Math.min(working.length, working.length - employed + unpaidLeave);
}
