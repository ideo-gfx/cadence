import Link from "next/link";
import { Badge, Card, EmptyState, buttonClass } from "@/components/ui";
import { progress, type Company, type Item, type JoiningForm } from "@/lib/joining";
import { createClient } from "@/lib/supabase/server";
import { dayLabel, vaultNotReady, type Bgv } from "@/lib/vault";
import { CopyLink, RemindButton, SendButton } from "./joining-buttons";

type Person = { id: string; full_name: string | null; email: string; employee_code: string | null; designation: string | null };
const STAGES = ["Not sent", "Still filling", "Waiting for your check", "Verified"] as const;

/** HR's view of who has the joining form and where each one is. */
export async function JoiningTracker({ people, bgv, edits }: { people: Person[]; bgv: Map<string, Bgv>; edits: boolean }) {
  const supabase = await createClient();
  const [forms, companies, items] = await Promise.all([
    supabase.from("joining_forms").select("*"),
    supabase.from("joining_companies").select("*"),
    supabase.from("joining_items").select("*"),
  ]);
  if (vaultNotReady(forms.error)) {
    return <EmptyState title="Joining forms aren't switched on yet">Run supabase/migrations/0046_joining_form.sql once in the Supabase SQL Editor, then refresh this page.</EmptyState>;
  }
  const byId = new Map(((forms.data ?? []) as JoiningForm[]).map((f) => [f.user_id, f]));
  const rows = people.map((p) => {
    const form = byId.get(p.id);
    const mine = ((items.data ?? []) as Item[]).filter((i) => i.user_id === p.id);
    const pr = form ? progress({ form, items: mine, companies: ((companies.data ?? []) as Company[]).filter((c) => c.user_id === p.id) }) : null;
    const status = bgv.get(p.id)?.status;
    const state = !form ? { stage: 0, text: "Not sent", tone: "neutral" as const }
      : form.status === "returned" ? { stage: 1, text: "Sent back", tone: "warning" as const }
      : form.status !== "submitted" ? { stage: 1, text: form.status === "sent" ? "Sent" : "Filling", tone: "neutral" as const }
      : status === "success" ? { stage: 3, text: "Verified", tone: "success" as const }
      : status === "failed" ? { stage: -1, text: "Failed", tone: "danger" as const }
      : mine.every((i) => i.status === "verified") ? { stage: 2, text: "Ready to decide", tone: "warning" as const }
      : { stage: 2, text: "Ready to verify", tone: "warning" as const };
    return { p, form, state, pct: pr ? Math.round((pr.done / pr.total) * 100) : 0 };
  }).sort((a, b) => (a.state.stage === 2 ? -1 : 0) - (b.state.stage === 2 ? -1 : 0));
  const notSent = rows.filter((r) => !r.form).map((r) => r.p.id);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {STAGES.map((label, stage) => (
          <Card key={label} className="p-4"><div className="text-sm text-muted">{label}</div>
            <div className="mt-1 text-2xl font-semibold text-fg">{rows.filter((r) => r.state.stage === stage).length}</div></Card>
        ))}
      </div>
      {edits && (
        <div className="flex flex-wrap justify-end gap-2">
          <CopyLink />
          {notSent.length > 0 && <SendButton ids={notSent} label={`Send form to all ${notSent.length} who don't have it`} primary />}
        </div>
      )}
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-sm">
          <thead><tr className="border-b border-line-subtle text-left text-xs text-muted">
            <th className="px-5 py-3 font-medium">Employee</th><th className="px-5 py-3 font-medium">Uploaded</th>
            <th className="px-5 py-3 font-medium">Status</th><th className="px-5 py-3 font-medium">Last activity</th><th /></tr></thead>
          <tbody>{rows.map(({ p, form, state, pct }) => (
            <tr key={p.id} className="border-b border-line-subtle last:border-0">
              <td className="px-5 py-3"><div className="font-medium text-fg">{p.full_name || p.email}</div>
                <div className="text-xs text-muted">{[p.employee_code, p.designation].filter(Boolean).join(" · ")}</div></td>
              <td className="px-5 py-3"><div className="h-1.5 w-40 overflow-hidden rounded-full bg-subtle" title={`${pct}%`}>
                <div className="h-full bg-primary" style={{ width: `${pct}%` }} /></div></td>
              <td className="px-5 py-3"><Badge tone={state.tone}>{state.text}</Badge></td>
              <td className="px-5 py-3 text-muted">{form ? dayLabel(form.updated_at) : "—"}</td>
              <td className="px-5 py-3"><div className="flex justify-end gap-2">
                {!form && edits && <SendButton ids={[p.id]} label="Send form" />}
                {form && edits && form.status !== "submitted" && <RemindButton id={p.id} />}
                {form && <Link href={`/documents/${p.id}/joining`} className={buttonClass({ variant: state.stage === 2 && edits ? "primary" : "secondary", size: "sm" })}>
                  {state.stage === 2 && edits ? "Review" : "View"}</Link>}
              </div></td>
            </tr>))}</tbody>
        </table>
      </Card>
    </div>
  );
}
