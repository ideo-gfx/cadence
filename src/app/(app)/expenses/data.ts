import type { SupabaseClient } from "@supabase/supabase-js";
import type { ExpenseCategory } from "@/lib/expenses";

/** Monthly limits per category, and what a person already claimed in the month of `today`. */
export async function limitsAndUsage(supabase: SupabaseClient, userId: string, today: string, excludeClaim?: string) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const [{ data: lim }, { data: claims }] = await Promise.all([
    supabase.from("expense_limits").select("category, monthly_limit"),
    supabase.from("expense_claims").select("id").eq("user_id", userId).in("state", ["pending", "approved", "paid"]),
  ]);
  const ids = (claims ?? []).map((c) => c.id as string).filter((id) => id !== excludeClaim);
  const { data: items } = ids.length
    ? await supabase.from("expense_items").select("category, amount").in("claim_id", ids).gte("spent_on", monthStart)
    : { data: [] as { category: string; amount: number }[] };
  const limits: Partial<Record<ExpenseCategory, number | null>> = {};
  for (const l of lim ?? []) limits[l.category as ExpenseCategory] = l.monthly_limit == null ? null : Number(l.monthly_limit);
  const used: Partial<Record<ExpenseCategory, number>> = {};
  for (const i of items ?? []) used[i.category as ExpenseCategory] = (used[i.category as ExpenseCategory] ?? 0) + Number(i.amount);
  return { limits, used };
}
