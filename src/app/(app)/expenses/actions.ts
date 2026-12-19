"use server";

import { revalidatePath } from "next/cache";
import { approversOf, hrUsers, nameOf, notify } from "@/lib/notify";
import { createClient, getProfile } from "@/lib/supabase/server";
import { CATEGORIES, SETUP_MESSAGE, expensesNotReady, inr, type ExpenseCategory } from "@/lib/expenses";
import { isIsoDate } from "@/lib/workday";

export type ActionState = { ok: boolean; message: string; id?: string } | null;

const fail = (e: unknown): ActionState => ({
  ok: false,
  message: expensesNotReady(e as { message?: string }) ? SETUP_MESSAGE : ((e as Error).message ?? "Something went wrong."),
});
const done = (message: string, id?: string): ActionState => {
  revalidatePath("/expenses");
  revalidatePath("/team");
  if (id) revalidatePath(`/expenses/${id}`);
  return { ok: true, message, id };
};

export type ItemInput = {
  spent_on: string;
  category: ExpenseCategory;
  amount: number;
  project_id: string | null;
  billable: boolean;
  notes: string;
  receipt: { path: string; name: string } | null;
};

/** Saves a claim (new or an open one of mine), then sends it for approval when asked. */
export async function saveClaim(input: { id: string; title: string; items: ItemInput[]; submit: boolean }): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Your session ended. Sign in again." };
    const title = input.title.trim();
    if (!title) return { ok: false, message: "Give the claim a title." };
    if (input.items.length === 0) return { ok: false, message: "Add at least one expense." };
    for (const [i, it] of input.items.entries()) {
      const n = `Expense ${i + 1}`;
      if (!isIsoDate(it.spent_on)) return { ok: false, message: `${n}: pick the date.` };
      if (!CATEGORIES.includes(it.category)) return { ok: false, message: `${n}: pick a category.` };
      if (!(it.amount > 0)) return { ok: false, message: `${n}: enter the amount.` };
      if (it.billable && !it.project_id) return { ok: false, message: `${n}: pick the project to bill it to.` };
    }
    const supabase = await createClient();
    const { data: existing, error: readErr } = await supabase.from("expense_claims").select("id, user_id, state").eq("id", input.id).maybeSingle();
    if (readErr) return fail(readErr);
    if (existing) {
      if (existing.user_id !== me.id || !["draft", "changes"].includes(existing.state as string)) return { ok: false, message: "This claim can't be edited any more." };
      const { error } = await supabase.from("expense_claims").update({ title }).eq("id", input.id);
      if (error) return fail(error);
      const { error: delErr } = await supabase.from("expense_items").delete().eq("claim_id", input.id);
      if (delErr) return fail(delErr);
    } else {
      const { error } = await supabase.from("expense_claims").insert({ id: input.id, user_id: me.id, title });
      if (error) return fail(error);
    }
    const { error: itemErr } = await supabase.from("expense_items").insert(
      input.items.map((it) => ({
        claim_id: input.id,
        spent_on: it.spent_on,
        category: it.category,
        amount: Math.round(it.amount * 100) / 100,
        project_id: it.project_id || null,
        billable: it.billable,
        notes: it.notes.trim(),
        receipt_path: it.receipt?.path ?? null,
        receipt_name: it.receipt?.name ?? null,
      })),
    );
    if (itemErr) return fail(itemErr);
    if (!input.submit) return done("Draft saved.", input.id);

    const { data, error } = await supabase.rpc("submit_expense_claim", { p_id: input.id });
    if (error) return { ...fail(error)!, id: input.id };
    const who = me.full_name || me.email;
    const total = inr(Number(data?.total ?? 0));
    if (data?.state === "pending") {
      await notify(await approversOf(me.id), { category: "expenses", title: `${who} sent an expense claim`, body: `${title} · ${total}`, href: "/expenses?tab=review" }, me.id);
      return done("Sent to your manager for approval.", input.id);
    }
    await notify(await hrUsers(), { category: "expenses", title: `Claim ready to pay: ${who}`, body: `${title} · ${total}`, href: "/expenses?tab=pay" }, me.id);
    return done("Approved. HR will pay it.", input.id);
  } catch (e) {
    return fail(e);
  }
}

export async function deleteClaim(id: string): Promise<ActionState> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.from("expense_claims").delete().eq("id", id);
    if (error) return fail(error);
    return done("Draft deleted.");
  } catch (e) {
    return fail(e);
  }
}

export async function reviewClaim(id: string, action: "approve" | "changes" | "reject", note: string): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Your session ended. Sign in again." };
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("review_expense_claim", { p_id: id, p_action: action, p_note: note });
    if (error) return fail(error);
    const total = inr(Number(data?.total ?? 0));
    const by = me.full_name || me.email;
    const title = String(data?.title ?? "your claim");
    const mine = data?.user_id as string;
    if (action === "approve") {
      await notify([mine], { category: "expenses", title: "Expense claim approved", body: `${title} · ${total}. HR will pay it next.`, href: `/expenses/${id}` });
      await notify(await hrUsers(), { category: "expenses", title: `Claim ready to pay: ${await nameOf(mine)}`, body: `${title} · ${total}`, href: "/expenses?tab=pay" }, me.id);
    } else {
      await notify([mine], {
        category: "expenses",
        title: action === "changes" ? "Expense claim sent back" : "Expense claim rejected",
        body: `${by}: ${note.trim()}`,
        href: `/expenses/${id}`,
      });
    }
    return done(action === "approve" ? "Approved." : action === "changes" ? "Sent back for changes." : "Rejected.", id);
  } catch (e) {
    return fail(e);
  }
}

export async function payClaims(ids: string[], paidOn: string, ref: string): Promise<ActionState> {
  try {
    if (ids.length === 0) return { ok: false, message: "Select at least one claim." };
    if (!isIsoDate(paidOn)) return { ok: false, message: "Choose the payment date." };
    const supabase = await createClient();
    const { data: claims } = await supabase.from("expense_claims").select("id, user_id, title, total").in("id", ids).eq("state", "approved");
    const { data, error } = await supabase.rpc("pay_expense_claims", { p_ids: ids, p_paid_on: paidOn, p_ref: ref });
    if (error) return fail(error);
    for (const c of claims ?? []) {
      await notify([c.user_id as string], { category: "expenses", title: "Expense claim paid", body: `${c.title} · ${inr(Number(c.total))}${ref.trim() ? ` · Ref ${ref.trim()}` : ""}`, href: `/expenses/${c.id}` });
    }
    return done(`${data ?? 0} claim${data === 1 ? "" : "s"} marked as paid.`);
  } catch (e) {
    return fail(e);
  }
}

export async function setLimit(category: ExpenseCategory, limit: number | null): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me || !(me.is_admin || me.is_hr)) return { ok: false, message: "Only HR and admins can change limits." };
    if (limit !== null && !(limit >= 0)) return { ok: false, message: "Enter a valid amount, or leave it empty for no limit." };
    const supabase = await createClient();
    const { error } = await supabase.from("expense_limits").upsert({ category, monthly_limit: limit });
    if (error) return fail(error);
    return done("Limit saved.");
  } catch (e) {
    return fail(e);
  }
}
