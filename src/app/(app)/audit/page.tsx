import { Forward } from "@/components/Forward";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Button, Card, EmptyState, Select, cx } from "@/components/ui";
import { createClient, getProfile, homeFor } from "@/lib/supabase/server";
import {
  AUDIT_CATEGORIES, AUDIT_COLUMNS, AUDIT_PAGE_SIZE, HR_AUDIT_CATEGORIES, canSeeAudit, changeLines, describe, isUuid,
  recordText, seesAllAudit, sinceFor, whenText, type AuditEntry, type Tone,
} from "@/lib/audit";

const tones: Record<Tone, "success" | "warning" | "danger" | "info" | "primary"> = { ok: "success", warn: "warning", bad: "danger", info: "info", brand: "primary" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ cat?: string; days?: string; person?: string; p?: string }> }) {
  const me = await getProfile();
  if (!me) redirect("/");
  if (!canSeeAudit(me)) return <Forward to={homeFor[me.role]} />;

  const q = await searchParams;
  const all = seesAllAudit(me);
  const cats = AUDIT_CATEGORIES.filter(([c]) => all || HR_AUDIT_CATEGORIES.includes(c));
  const cat = cats.some(([c]) => c === q.cat) ? q.cat! : "";
  const days = ["1", "7", "30", "90", "all"].includes(q.days ?? "") ? q.days! : "7";
  const person = isUuid(q.person) ? q.person! : "";
  const page = Math.max(0, Math.min(200, Number(q.p) || 0));

  // Row-level security decides what this person may read; the filters only narrow it.
  const supabase = await createClient();
  let query = supabase.from("audit_log").select(AUDIT_COLUMNS).order("id", { ascending: false }).range(page * AUDIT_PAGE_SIZE, page * AUDIT_PAGE_SIZE + AUDIT_PAGE_SIZE);
  if (cat) query = query.eq("category", cat);
  const since = sinceFor(days);
  if (since) query = query.gte("created_at", since);
  if (person) query = query.or(`actor_id.eq.${person},subject_id.eq.${person}`);
  const { data, error } = await query;
  const rows = ((data ?? []) as AuditEntry[]).slice(0, AUDIT_PAGE_SIZE);
  const more = (data ?? []).length > AUDIT_PAGE_SIZE;

  const { data: people } = await supabase.from("profiles").select("id, full_name").neq("full_name", "").order("full_name");

  const href = (o: Record<string, string>) => {
    const sp = new URLSearchParams({ days, ...(cat ? { cat } : {}), ...(person ? { person } : {}), ...o });
    for (const [k, v] of [...sp.entries()]) if (!v) sp.delete(k);
    return `/audit?${sp.toString()}`;
  };
  const exportHref = `/audit/export?${new URLSearchParams({ days, ...(cat ? { cat } : {}), ...(person ? { person } : {}) }).toString()}`;
  const chip = (on: boolean) => cx("rounded-full border px-3 py-1 text-sm", on ? "border-primary bg-subtle text-fg" : "border-line-subtle text-muted hover:text-fg");

  return (
    <AppShell
      title="Audit log"
      description="Who changed what, and when. Read-only: nobody can edit or delete an entry. Pay amounts, bank details and typed text are never stored."
      actions={<Link href={exportHref} prefetch={false} className="inline-flex h-10 items-center rounded-lg border border-line-strong px-4 text-md text-fg hover:bg-subtle">Export CSV</Link>}
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href={href({ cat: "", p: "" })} className={chip(!cat)}>All</Link>
        {cats.map(([c, l]) => (
          <Link key={c} href={href({ cat: c, p: "" })} className={chip(cat === c)}>{l}</Link>
        ))}
      </div>

      <form action="/audit" className="mb-5 flex flex-wrap items-end gap-3">
        {cat && <input type="hidden" name="cat" value={cat} />}
        <label className="text-xs text-muted">
          Period
          <Select name="days" defaultValue={days} className="mt-1 w-40">
            <option value="1">Today</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="all">Everything</option>
          </Select>
        </label>
        <label className="text-xs text-muted">
          Person (did it, or it was done to them)
          <Select name="person" defaultValue={person} className="mt-1 w-64">
            <option value="">Everyone</option>
            {(people ?? []).map((p) => (
              <option key={p.id} value={p.id}>{p.full_name}</option>
            ))}
          </Select>
        </label>
        <Button type="submit" variant="secondary">Apply</Button>
      </form>

      {error ? (
        <EmptyState title="The audit log is not set up yet">Run migration 0043_audit_log.sql in Supabase, then come back.</EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing logged for this view">Changes show up here the moment someone makes them. Try a longer period.</EmptyState>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[56rem] text-left text-sm">
            <thead>
              <tr className="border-b border-line-subtle text-xs text-muted">
                <th className="px-4 py-3 font-medium">When</th>
                <th className="px-4 py-3 font-medium">Who</th>
                <th className="px-4 py-3 font-medium">Action</th>
                <th className="px-4 py-3 font-medium">Record</th>
                <th className="px-4 py-3 font-medium">Change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => {
                const d = describe(e);
                const lines = changeLines(e.changes);
                return (
                  <tr key={e.id} className="border-b border-line-subtle align-top last:border-0">
                    <td className="whitespace-nowrap px-4 py-3 text-muted">{whenText(e.created_at)}</td>
                    <td className="px-4 py-3 text-fg">{e.actor_name}</td>
                    <td className="px-4 py-3"><Badge tone={tones[d.tone]}>{d.label}</Badge></td>
                    <td className="px-4 py-3 text-fg">{recordText(e) || <span className="text-muted">·</span>}</td>
                    <td className="px-4 py-3">
                      {lines.length === 0 ? (
                        <span className="text-muted">·</span>
                      ) : (
                        <ul className="space-y-1">
                          {lines.map((l, i) => (
                            <li key={i} className={l.hidden ? "text-xs text-muted" : "text-fg-secondary"}>{l.hidden ? `🔒 ${l.text}` : l.text}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      {(page > 0 || more) && (
        <div className="mt-4 flex items-center justify-between text-sm text-muted">
          {page > 0 ? <Link href={href({ p: String(page - 1) })} className="text-fg underline">← Newer</Link> : <span />}
          <span>Page {page + 1}</span>
          {more ? <Link href={href({ p: String(page + 1) })} className="text-fg underline">Older →</Link> : <span />}
        </div>
      )}
    </AppShell>
  );
}
