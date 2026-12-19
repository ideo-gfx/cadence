import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, buttonClass, cx } from "@/components/ui";
import { initialsOf } from "@/lib/company";
import { accessLabel, accessOf } from "@/lib/people";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";

type P = { id: string; full_name: string; email: string; designation?: string; role: "employee" | "manager" | "executive"; is_admin: boolean; is_hr?: boolean; is_intern?: boolean; manager_id: string | null };

export default async function OrgChartPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string }> }) {
  const me = await getProfile();
  if (!me) redirect("/");
  const { view = "tree", q = "" } = await searchParams;
  const { data } = await createAdminClient()
    .from("profiles")
    .select("id, full_name, email, designation, role, is_admin, is_hr, is_intern, manager_id")
    .eq("active", true)
    .order("full_name");
  const people = (data ?? []) as P[];
  const ids = new Set(people.map((p) => p.id));
  const kids = new Map<string, P[]>();
  for (const p of people) if (p.manager_id && ids.has(p.manager_id)) kids.set(p.manager_id, [...(kids.get(p.manager_id) ?? []), p]);
  const roots = people.filter((p) => !p.manager_id || !ids.has(p.manager_id));
  const needle = q.trim().toLowerCase();
  const found = needle ? people.filter((p) => `${p.full_name} ${p.designation ?? ""} ${p.email}`.toLowerCase().includes(needle)) : people;
  const managerName = (p: P) => people.find((m) => m.id === p.manager_id)?.full_name;

  const Card1 = ({ p }: { p: P }) => (
    <div className="flex items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-on-brand">{initialsOf(p.full_name)}</span>
      <div className="min-w-0">
        <div className="truncate text-sm font-medium text-fg">{p.full_name || p.email}</div>
        <div className="truncate text-xs text-muted">{p.designation || accessLabel[accessOf(p)]}</div>
      </div>
      {(kids.get(p.id)?.length ?? 0) > 0 && <Badge className="ml-auto">{kids.get(p.id)!.length} report{kids.get(p.id)!.length === 1 ? "" : "s"}</Badge>}
    </div>
  );

  const Node = ({ p, depth }: { p: P; depth: number }) => {
    const c = kids.get(p.id) ?? [];
    return (
      <li>
        <details open={depth < 2} className="group">
          <summary className="flex cursor-pointer list-none items-center rounded-xl border border-line-subtle bg-surface p-3 outline-none transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-focus [&::-webkit-details-marker]:hidden">
            <div className="min-w-0 flex-1"><Card1 p={p} /></div>
          </summary>
          <div className="px-3 pb-1 pt-2 text-xs text-muted">
            <a href={`mailto:${p.email}`} className="text-link hover:underline">{p.email}</a>
            {" · "}{accessLabel[accessOf(p)]}
            {managerName(p) && <> · Reports to {managerName(p)}</>}
          </div>
          {c.length > 0 && (
            <ul className="ml-5 mt-2 space-y-2 border-l border-line-subtle pl-4">
              {c.map((k) => <Node key={k.id} p={k} depth={depth + 1} />)}
            </ul>
          )}
        </details>
      </li>
    );
  };

  const tab = (v: string, label: string) => (
    <Link href={`/org-chart?view=${v}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className={buttonClass({ variant: view === v ? "primary" : "secondary", size: "sm" })}>{label}</Link>
  );

  return (
    <AppShell profile={me} title="Org chart" description="Who reports to whom. Open a person to see their details.">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {tab("tree", "Tree")}
        {tab("list", "List")}
        <form className="ml-auto flex gap-2" action="/org-chart">
          <input type="hidden" name="view" value={needle ? "list" : view} />
          <input name="q" defaultValue={q} placeholder="Search name, role or email" className="h-8 w-64 rounded-lg border border-control-line bg-control px-3 text-xs text-fg outline-none placeholder:text-placeholder focus:border-focus focus:ring-3 focus:ring-focus/20" />
        </form>
      </div>
      {people.length === 0 ? (
        <EmptyState title="Nobody here yet" />
      ) : view === "list" || needle ? (
        <Card className="divide-y divide-line-subtle p-2">
          {found.length === 0 && <p className="p-4 text-sm text-fg-secondary">No one matches.</p>}
          {found.map((p) => (
            <div key={p.id} className="p-3">
              <Card1 p={p} />
              <div className={cx("mt-1 pl-[52px] text-xs text-muted")}>{p.email}{managerName(p) ? ` · Reports to ${managerName(p)}` : ""}</div>
            </div>
          ))}
        </Card>
      ) : (
        <Card className="p-4">
          <ul className="space-y-2">{roots.map((r) => <Node key={r.id} p={r} depth={0} />)}</ul>
        </Card>
      )}
    </AppShell>
  );
}
