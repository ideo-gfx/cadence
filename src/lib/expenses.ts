export type ExpenseCategory = "travel" | "meals" | "client" | "internet" | "software" | "office" | "other";
export type ClaimState = "draft" | "pending" | "changes" | "approved" | "paid" | "rejected";

export const CATEGORIES: ExpenseCategory[] = ["travel", "meals", "client", "internet", "software", "office", "other"];
export const categoryLabel: Record<ExpenseCategory, string> = {
  travel: "Travel",
  meals: "Meals",
  client: "Client entertainment",
  internet: "Internet and phone",
  software: "Software",
  office: "Office supplies",
  other: "Other",
};

export const stateLabel: Record<ClaimState, string> = {
  draft: "Draft",
  pending: "Pending manager",
  changes: "Needs changes",
  approved: "Approved",
  paid: "Paid",
  rejected: "Rejected",
};
export const stateTone: Record<ClaimState, "neutral" | "warning" | "danger" | "success" | "info"> = {
  draft: "neutral",
  pending: "warning",
  changes: "danger",
  approved: "success",
  paid: "info",
  rejected: "danger",
};

/** A receipt is needed for any single expense above this (rupees). */
export const RECEIPT_OVER = 500;
/** An expense can be claimed up to this many days after it was spent. */
export const WINDOW_DAYS = 30;
export const MAX_BYTES = 5 * 1024 * 1024;
export const ALLOWED = ["application/pdf", "image/jpeg", "image/png"];
export const FILE_HINT = "PDF, JPG or PNG, up to 5 MB";

export type Claim = {
  id: string;
  user_id: string;
  title: string;
  state: ClaimState;
  total: number;
  submitted_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string;
  paid_at: string | null;
  paid_on: string | null;
  pay_ref: string;
  created_at: string;
};
export type Item = {
  id: string;
  claim_id: string;
  spent_on: string;
  category: ExpenseCategory;
  amount: number;
  project_id: string | null;
  billable: boolean;
  notes: string;
  receipt_path: string | null;
  receipt_name: string | null;
};

export const toClaim = (r: Record<string, unknown>): Claim => ({ ...(r as unknown as Claim), total: Number(r.total) });
export const toItem = (r: Record<string, unknown>): Item => ({ ...(r as unknown as Item), amount: Number(r.amount) });

const MISSING = /relation .* does not exist|schema cache|Could not find the (table|function)|does not exist/i;
/** True while migration 0041 has not been run. */
export const expensesNotReady = (e: { message?: string } | null | undefined) => !!e && MISSING.test(e.message ?? "");
export const SETUP_MESSAGE = "Expenses aren't switched on yet. Run supabase/migrations/0041_expenses.sql in the Supabase SQL Editor.";

export const TABS = ["mine", "review", "pay", "all"] as const;
export type ExpenseTab = (typeof TABS)[number];

export const inr = (n: number) => "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(n);
