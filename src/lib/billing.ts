// Billing and utilisation (migration 0025). Hours count submitted and approved days only.

/** Target share of available hours that should be billable. */
export const UTILISATION_TARGET = 75;
/** A project turns amber at this share of its hours budget, red above 100%. */
export const BUDGET_WARN = 80;

export type BillingType = "fixed" | "hourly" | "internal";
export const billingTypeLabel: Record<BillingType, string> = { fixed: "Fixed fee", hourly: "Hourly", internal: "Non-billable" };

export type ProjectRowData = {
  project_id: string;
  project: string;
  client: string | null;
  billing_type: BillingType;
  period_hours: number;
  total_hours: number;
  budget_hours: number | null;
  budget_amount: number | null;
  rate: number | null;
  active: boolean;
};
export type UtilRow = { user_id: string; name: string; available: number; billable: number; non_billable: number };

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
export const toProject = (r: Record<string, unknown>): ProjectRowData => ({
  project_id: String(r.project_id),
  project: String(r.project),
  client: (r.client as string | null) ?? null,
  billing_type: r.billing_type as BillingType,
  period_hours: num(r.period_hours),
  total_hours: num(r.total_hours),
  budget_hours: r.budget_hours == null ? null : Number(r.budget_hours),
  budget_amount: r.budget_amount == null ? null : Number(r.budget_amount),
  rate: r.rate == null ? null : Number(r.rate),
  active: Boolean(r.active),
});
export const toUtil = (r: Record<string, unknown>): UtilRow => ({
  user_id: String(r.user_id),
  name: String(r.name),
  available: num(r.available),
  billable: num(r.billable),
  non_billable: num(r.non_billable),
});

/** Share of the hours budget used, or null when there is no budget. */
export const budgetUsed = (p: ProjectRowData) =>
  p.budget_hours && p.budget_hours > 0 ? (p.total_hours / p.budget_hours) * 100 : null;

/** Value for the period: hourly = hours x rate; fixed = the fee earned so far, in proportion to hours used (capped at the fee). */
export function projectValue(p: ProjectRowData): number | null {
  if (p.billing_type === "hourly") return p.rate == null ? null : p.period_hours * p.rate;
  if (p.billing_type === "fixed") {
    const used = budgetUsed(p);
    return p.budget_amount == null || used === null ? null : (p.budget_amount * Math.min(used, 100)) / 100;
  }
  return null;
}

export const utilisation = (u: UtilRow) => (u.available > 0 ? (u.billable / u.available) * 100 : 0);

/** Indian-style short rupees: ₹4.8 L, ₹1.2 Cr. */
export function rupees(n: number | null) {
  if (n === null) return "-";
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(2).replace(/\.?0+$/, "")} Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(1).replace(/\.0$/, "")} L`;
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}
export const hoursText = (h: number) => `${Number.isInteger(h) ? h : h.toFixed(1)} h`;

export const BILLING_TABS = ["projects", "clients", "utilisation"] as const;
export type BillingTab = (typeof BILLING_TABS)[number];
