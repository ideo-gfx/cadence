import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, buttonClass, cx } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { categoryLabel, handledCategories, isHandler, statusLabel, statusTone, ticketRef, ticketsNotReady, type Ticket, type TicketStatus } from "@/lib/tickets";
import { dayLabel } from "@/lib/vault";

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ view?: string; status?: string }> }) {
  const me = await getProfile();
  if (!me) redirect("/");
  const { view, status } = await searchParams;
  const handler = isHandler(me);
  const queue = handler && view !== "mine";
  const db = createAdminClient();
  let q = db.from("tickets").select("*").order("created_at", { ascending: false }).limit(200);
  q = queue ? q.in("category", handledCategories(me)) : q.eq("user_id", me.id);
  if (queue && (status === "open" || status === "in_progress" || status === "resolved")) q = q.eq("status", status);
  else if (queue) q = q.neq("status", "resolved");
  const { data, error } = await q;
  const list = (data ?? []) as Ticket[];
  const names = new Map<string, string>();
  if (queue && list.length) {
    const { data: ps } = await db.from("profiles").select("id, full_name").in("id", [...new Set(list.map((t) => t.user_id))]);
    for (const p of ps ?? []) names.set(p.id as string, p.full_name as string);
  }
  const tab = (href: string, label: string, on: boolean) => (
    <Link href={href} className={cx("rounded-full border px-3 py-1 text-xs", on ? "border-primary bg-primary-light font-semibold text-brand-fg" : "border-line text-fg-secondary hover:bg-hover")}>{label}</Link>
  );
  const age = (iso: string) => {
    const h = Math.round((Date.now() - new Date(iso).getTime()) / 3600000);
    return h < 24 ? `${Math.max(1, h)}h` : `${Math.round(h / 24)}d`;
  };
  return (
    <AppShell
      title={queue ? "Tickets" : "My tickets"}
      description={queue ? "Everything raised in the categories you handle." : "Issues you raised, and where they stand."}
      actions={<Link href="/tickets" className={buttonClass()}>Raise an Issue</Link>}
    >
      {handler && (
        <div className="mb-4 flex flex-wrap gap-2">
          {tab("/tickets/all", "Queue", queue && !status)}
          {tab("/tickets/all?status=in_progress", "In progress", queue && status === "in_progress")}
          {tab("/tickets/all?status=resolved", "Resolved", queue && status === "resolved")}
          {tab("/tickets/all?view=mine", "Raised by me", !queue)}
        </div>
      )}
      {error && ticketsNotReady(error) ? (
        <EmptyState title="Tickets aren't switched on yet">Run supabase/migrations/0033_tickets.sql in the Supabase SQL Editor.</EmptyState>
      ) : list.length === 0 ? (
        <EmptyState title={queue ? "Nothing waiting" : "No tickets yet"}>{queue ? "New tickets show up here and in the bell." : "When you raise an issue it appears here, with its replies."}</EmptyState>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead><tr className="border-b border-line-subtle text-left text-xs text-muted">
              <th className="px-5 py-3 font-medium">Ticket</th><th className="px-5 py-3 font-medium">Title</th>
              {queue && <th className="px-5 py-3 font-medium">From</th>}
              <th className="px-5 py-3 font-medium">Category</th><th className="px-5 py-3 font-medium">{queue ? "Age" : "Raised"}</th><th className="px-5 py-3 font-medium">Status</th>
            </tr></thead>
            <tbody>{list.map((t) => (
              <tr key={t.id} className="border-b border-line-subtle last:border-0 hover:bg-hover">
                <td className="px-5 py-3"><Link href={`/tickets/${t.id}`} className="font-medium text-brand-fg">{ticketRef(t.number)}</Link></td>
                <td className="px-5 py-3 text-fg">{t.title}</td>
                {queue && <td className="px-5 py-3">{names.get(t.user_id) ?? "Former member"}</td>}
                <td className="px-5 py-3 text-muted">{categoryLabel[t.category]}</td>
                <td className="px-5 py-3 text-muted">{queue ? age(t.created_at) : dayLabel(t.created_at)}</td>
                <td className="px-5 py-3"><Badge tone={statusTone[t.status as TicketStatus]}>{statusLabel[t.status as TicketStatus]}</Badge></td>
              </tr>))}</tbody>
          </table>
        </Card>
      )}
    </AppShell>
  );
}
