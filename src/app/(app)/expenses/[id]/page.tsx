import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card } from "@/components/ui";
import { directory } from "@/lib/directory";
import { categoryLabel, inr, stateLabel, stateTone, toClaim, toItem, RECEIPT_OVER } from "@/lib/expenses";
import { createClient, getProfile } from "@/lib/supabase/server";
import { formatDay, teamToday } from "@/lib/workday";
import { limitsAndUsage } from "../data";
import { ClaimForm, DeleteDraftButton, ReviewPanel } from "../forms";

const day = (d: string) => formatDay(d, { day: "numeric", month: "short", year: "numeric" });

export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await getProfile();
  if (!profile) redirect("/");
  const supabase = await createClient();
  const { data: row } = await supabase.from("expense_claims").select("*").eq("id", id).maybeSingle();
  if (!row) notFound();
  const claim = toClaim(row);
  const [{ data: itemData }, { data: projectData }, { data: people }] = await Promise.all([
    supabase.from("expense_items").select("*").eq("claim_id", id).order("spent_on"),
    supabase.from("projects").select("id, name").order("name"),
    directory([claim.user_id, claim.reviewed_by ?? claim.user_id]).then((data) => ({ data })),
  ]);
  const items = (itemData ?? []).map(toItem);
  const projects = (projectData ?? []).map((p) => ({ id: p.id as string, name: p.name as string }));
  const projectName = new Map(projects.map((p) => [p.id, p.name]));
  const who = (uid: string | null) => {
    const p = (people ?? []).find((x) => x.id === uid);
    return p ? ((p.full_name as string) || (p.email as string)) : "Someone";
  };
  const mine = claim.user_id === profile.id;
  const today = teamToday();

  if (mine && (claim.state === "draft" || claim.state === "changes")) {
    const { limits, used } = await limitsAndUsage(supabase, profile.id, today, claim.id);
    return (
      <AppShell title={claim.state === "changes" ? "Update your claim" : "Edit draft"} description={claim.title} actions={claim.state === "draft" ? <DeleteDraftButton id={claim.id} /> : undefined}>
        <ClaimForm
          userId={profile.id}
          claimId={claim.id}
          today={today}
          projects={projects}
          initialTitle={claim.title}
          initialItems={items.map((i) => ({ spent_on: i.spent_on, category: i.category, amount: i.amount, project_id: i.project_id ?? "", billable: i.billable, notes: i.notes, receipt: i.receipt_path ? { path: i.receipt_path, name: i.receipt_name ?? "Receipt" } : null }))}
          limits={limits}
          used={used}
          note={claim.state === "changes" ? claim.review_note : undefined}
        />
      </AppShell>
    );
  }

  // Can I review it? Same rule as the database: I'm their manager or today's backup.
  const claimant = (people ?? []).find((p) => p.id === claim.user_id);
  const m = claimant?.manager_id as string | null | undefined;
  const canReview = claim.state === "pending" && !mine && !!m && (m === profile.id || profile.backup_for.includes(m));
  const limitInfo = canReview ? await limitsAndUsage(supabase, claim.user_id, claim.submitted_at?.slice(0, 10) ?? today, claim.id) : null;
  const overLimits = limitInfo
    ? [...new Set(items.map((i) => i.category))].flatMap((c) => {
        const lim = limitInfo.limits[c];
        if (lim == null) return [];
        const total = (limitInfo.used[c] ?? 0) + items.filter((i) => i.category === c).reduce((s, i) => s + i.amount, 0);
        return total > lim ? [`${categoryLabel[c]}: ${inr(total)} this month against a limit of ${inr(lim)}.`] : [];
      })
    : [];

  const steps = [
    { label: "Submitted", done: !!claim.submitted_at, note: claim.submitted_at ? day(claim.submitted_at.slice(0, 10)) : "" },
    { label: "Manager approved", done: ["approved", "paid"].includes(claim.state), note: claim.reviewed_at && ["approved", "paid"].includes(claim.state) ? `${who(claim.reviewed_by)}, ${day(claim.reviewed_at.slice(0, 10))}` : "" },
    { label: "Paid", done: claim.state === "paid", note: claim.paid_on ? day(claim.paid_on) : "" },
  ];

  return (
    <AppShell
      title={claim.title}
      description={`${who(claim.user_id)} · ${inr(claim.total)}`}
      actions={<Badge tone={stateTone[claim.state]}>{stateLabel[claim.state]}</Badge>}
    >
      <div className="max-w-3xl space-y-4">
        {claim.state !== "rejected" && (
          <Card className="flex flex-wrap gap-6 p-5">
            {steps.map((s) => (
              <div key={s.label} className="min-w-32">
                <div className={s.done ? "text-sm font-medium text-fg" : "text-sm text-muted"}>{s.done ? "✓ " : "○ "}{s.label}</div>
                {s.note && <div className="text-xs text-muted">{s.note}</div>}
              </div>
            ))}
          </Card>
        )}
        {claim.review_note && claim.state !== "pending" && (
          <Card className="p-4 text-sm text-fg-secondary">
            <span className="text-muted">Comment from {who(claim.reviewed_by)}: </span>
            {claim.review_note}
          </Card>
        )}
        {claim.state === "paid" && claim.pay_ref && <p className="text-sm text-muted">Bank reference: {claim.pay_ref}</p>}

        <Card className="overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line-subtle text-2xs uppercase tracking-wide text-muted">
              <tr><th className="p-3">Date</th><th className="p-3">Category</th><th className="p-3">Project</th><th className="p-3">Receipt</th><th className="p-3 text-right">Amount</th></tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className="border-b border-line-subtle align-top last:border-0">
                  <td className="p-3 text-muted">{day(i.spent_on)}</td>
                  <td className="p-3 text-fg">{categoryLabel[i.category]}{i.notes && <div className="text-xs text-muted">{i.notes}</div>}</td>
                  <td className="p-3 text-muted">{i.project_id ? projectName.get(i.project_id) ?? "Project" : "—"}{i.billable && <Badge tone="secondary" className="ml-2">Billable</Badge>}</td>
                  <td className="p-3">
                    {i.receipt_path ? <a className="text-link hover:underline" target="_blank" rel="noreferrer" href={`/expenses/file?path=${encodeURIComponent(i.receipt_path)}`}>{i.receipt_name ?? "Open"}</a> : i.amount > RECEIPT_OVER ? <Badge tone="danger">Missing</Badge> : <span className="text-muted">None</span>}
                  </td>
                  <td className="p-3 text-right text-fg">{inr(i.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        {overLimits.map((w) => (
          <p key={w} className="rounded-xl bg-warning/15 px-4 py-3 text-sm text-fg">Over the monthly limit. {w}</p>
        ))}
        {canReview && (
          <Card className="p-5">
            <ReviewPanel id={claim.id} />
          </Card>
        )}
        <Link href="/expenses" className="inline-block text-sm text-link hover:underline">← Back to expenses</Link>
      </div>
    </AppShell>
  );
}
