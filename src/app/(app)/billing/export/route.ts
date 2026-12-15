import { isMonth, monthBounds, monthOf } from "@/lib/attendance";
import { billingTypeLabel, budgetUsed, projectValue, toProject, toUtil, utilisation } from "@/lib/billing";
import { createClient, getProfile } from "@/lib/supabase/server";
import { teamToday } from "@/lib/workday";

const q = (v: string | number | null) => `"${String(v ?? "").replace(/"/g, '""')}"`;

export async function GET(req: Request) {
  const profile = await getProfile();
  if (!profile) return new Response("Sign in first", { status: 401 });
  const url = new URL(req.url);
  const tab = url.searchParams.get("tab") === "utilisation" ? "utilisation" : "projects";
  const asked = url.searchParams.get("month") ?? undefined;
  const month = isMonth(asked) && asked <= monthOf(teamToday()) ? asked : monthOf(teamToday());
  const { from, to } = monthBounds(month);
  const seesMoney = profile.is_admin || profile.role === "manager" || profile.role === "executive";
  const supabase = await createClient();
  const lines: string[] = [];
  if (tab === "projects") {
    const { data, error } = await supabase.rpc("billing_projects", { p_from: from, p_to: to });
    if (error) return new Response(error.message, { status: 403 });
    lines.push(["Project", "Client", "Type", "Hours this month", "Hours total", "Hours budget", "Budget used %", ...(seesMoney ? ["Value (INR)"] : [])].map(q).join(","));
    for (const r of (data ?? []) as Record<string, unknown>[]) {
      const p = toProject(r);
      const used = budgetUsed(p);
      lines.push([p.project, p.client, billingTypeLabel[p.billing_type], p.period_hours, p.total_hours, p.budget_hours, used === null ? "" : used.toFixed(0), ...(seesMoney ? [projectValue(p)?.toFixed(0) ?? ""] : [])].map(q).join(","));
    }
  } else {
    const { data, error } = await supabase.rpc("billing_utilisation", { p_from: from, p_to: to });
    if (error) return new Response(error.message, { status: 403 });
    lines.push(["Person", "Available h", "Billable h", "Non-billable h", "Utilisation %"].map(q).join(","));
    for (const r of (data ?? []) as Record<string, unknown>[]) {
      const u = toUtil(r);
      lines.push([u.name, u.available, u.billable, u.non_billable, utilisation(u).toFixed(0)].map(q).join(","));
    }
  }
  return new Response(lines.join("\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="billing-${tab}-${month}.csv"` },
  });
}
