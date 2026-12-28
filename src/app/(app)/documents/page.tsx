import { Forward } from "@/components/Forward";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, Icon } from "@/components/ui";
import { createClient, getProfile } from "@/lib/supabase/server";
import { teamToday } from "@/lib/workday";
import { bgvLabel, bgvTone, dayLabel, daysLeft, disputeLabel, disputeTone, vaultNotReady, type Bgv, type Dispute, type VaultDoc } from "@/lib/vault";
import { DisputeActions } from "./forms";
import { JoiningTracker } from "./JoiningTracker";
import { Policies } from "./Policies";

const TABS = [["joining", "Joining forms"], ["people", "People"], ["disputes", "Disputes"], ["bgv", "BGV status"], ["policies", "Policies"]] as const;

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  const sees = profile.is_admin || profile.is_hr || profile.role === "executive";
  if (!sees) return <Forward to="/documents/me" />;
  const edits = profile.is_admin || profile.is_hr;
  const { tab: asked } = await searchParams;
  const tab = TABS.some(([k]) => k === asked) ? asked! : "joining";

  const supabase = await createClient();
  const [people, disputes, bgv, docs] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email, employee_code, designation, active").eq("active", true).order("full_name"),
    supabase.from("vault_disputes").select("*").order("created_at", { ascending: false }),
    supabase.from("bgv_status").select("*"),
    supabase.from("vault_documents").select("id, user_id, expiry_on").not("user_id", "is", null),
  ]);
  if (vaultNotReady(disputes.error ?? bgv.error ?? docs.error)) {
    return (
      <AppShell title="Documents">
        <EmptyState title="The vault isn't switched on yet">Run supabase/migrations/0021_documents_vault.sql once in the Supabase SQL Editor, then refresh this page.</EmptyState>
      </AppShell>
    );
  }
  const list = people.data ?? [];
  const name = new Map(list.map((p) => [p.id as string, (p.full_name || p.email) as string]));
  const ds = (disputes.data ?? []) as Dispute[];
  const bs = new Map(((bgv.data ?? []) as Bgv[]).map((b) => [b.user_id, b]));
  const today = teamToday();
  const expiring = ((docs.data ?? []) as Pick<VaultDoc, "expiry_on">[]).filter((d) => { const l = daysLeft(d.expiry_on, today); return l !== null && l <= 30; }).length;
  const count = (s: string) => list.filter((p) => (bs.get(p.id)?.status ?? "not_started") === s).length;
  const openCount = ds.filter((d) => d.status !== "resolved").length;
  const per = (id: string) => (docs.data ?? []).filter((d) => d.user_id === id).length;

  return (
    <AppShell title="Documents" description="Employee files, policies, background checks and disputes.">
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[["Open disputes", openCount], ["BGV in progress", count("in_progress")], ["BGV failed", count("failed")], ["Expiring in 30 days", expiring]].map(([l, v]) => (
          <Card key={l} className="p-4"><div className="text-sm text-muted">{l}</div><div className="mt-1 text-2xl font-semibold text-fg">{v}</div></Card>
        ))}
      </div>
      <div className="mb-5 flex gap-1 overflow-x-auto whitespace-nowrap border-b border-line-subtle">
        {TABS.map(([k, label]) => (
          <Link key={k} href={`/documents?tab=${k}`} className={`-mb-px px-3.5 py-2 text-sm ${tab === k ? "border-b-2 border-primary text-brand-fg" : "text-fg-secondary"}`}>
            {label}{k === "disputes" && openCount > 0 ? ` (${openCount})` : ""}
          </Link>
        ))}
        <Link href="/documents/me" className="ml-auto px-3.5 py-2 text-sm text-brand-fg">My documents<Icon name="arrow-right" size={16} className="ml-1 inline align-[-3px]" /></Link>
      </div>

      {tab === "joining" && <JoiningTracker people={list} bgv={bs} edits={edits} />}

      {tab === "people" && (
        <Card className="overflow-x-auto"><table className="w-full min-w-[34rem] text-sm"><tbody>
          {list.map((p) => (
            <tr key={p.id} className="border-b border-line-subtle last:border-0">
              <td className="px-5 py-3"><div className="font-medium text-fg">{name.get(p.id)}</div><div className="text-xs text-muted">{[p.employee_code, p.designation].filter(Boolean).join(" · ")}</div></td>
              <td className="px-5 py-3 text-muted">{per(p.id)} documents</td>
              <td className="px-5 py-3"><Badge tone={bgvTone[bs.get(p.id)?.status ?? "not_started"]}>BGV: {bgvLabel[bs.get(p.id)?.status ?? "not_started"]}</Badge></td>
              <td className="px-5 py-3 text-right"><Link href={`/documents/${p.id}`} className="text-brand-fg">{edits ? "Open" : "View"}<Icon name="arrow-right" size={16} className="ml-1 inline align-[-3px]" /></Link></td>
            </tr>))}
        </tbody></table></Card>
      )}

      {tab === "disputes" && (ds.length === 0 ? <EmptyState title="No disputes">Issues employees raise about their documents show up here.</EmptyState> : (
        <Card className="overflow-x-auto"><table className="w-full min-w-[44rem] text-sm">
          <thead><tr className="border-b border-line-subtle text-left text-xs text-muted">
            <th className="px-5 py-3 font-medium">Raised by</th><th className="px-5 py-3 font-medium">About</th><th className="px-5 py-3 font-medium">Issue</th><th className="px-5 py-3 font-medium">Status</th>{edits && <th />}</tr></thead>
          <tbody>{ds.map((d) => (
            <tr key={d.id} className="border-b border-line-subtle align-top last:border-0">
              <td className="px-5 py-3"><Link href={`/documents/${d.user_id}`} className="text-fg hover:underline">{name.get(d.user_id) ?? "Former member"}</Link><div className="text-xs text-muted">{dayLabel(d.created_at)}</div></td>
              <td className="px-5 py-3">{d.ref_label || "General"}</td>
              <td className="px-5 py-3">{d.message}{d.hr_note && <div className="mt-1 text-muted">Reply: {d.hr_note}</div>}</td>
              <td className="px-5 py-3"><Badge tone={disputeTone[d.status]}>{disputeLabel[d.status]}</Badge></td>
              {edits && <td className="px-5 py-3"><DisputeActions id={d.id} status={d.status} note={d.hr_note} /></td>}
            </tr>))}</tbody></table></Card>
      ))}

      {tab === "bgv" && (
        <Card className="overflow-x-auto"><table className="w-full min-w-[34rem] text-sm"><tbody>
          {list.map((p) => { const b = bs.get(p.id); return (
            <tr key={p.id} className="border-b border-line-subtle last:border-0">
              <td className="px-5 py-3 font-medium text-fg">{name.get(p.id)}</td>
              <td className="px-5 py-3"><Badge tone={bgvTone[b?.status ?? "not_started"]}>{bgvLabel[b?.status ?? "not_started"]}</Badge></td>
              <td className="px-5 py-3 text-muted">{b ? dayLabel(b.updated_at) : "—"}{b?.note ? ` · ${b.note}` : ""}</td>
              <td className="px-5 py-3 text-right">{edits && <Link href={`/documents/${p.id}`} className="text-brand-fg">Update<Icon name="arrow-right" size={16} className="ml-1 inline align-[-3px]" /></Link>}</td>
            </tr>); })}
        </tbody></table></Card>
      )}

      {tab === "policies" && <Policies editable={edits} />}
    </AppShell>
  );
}
