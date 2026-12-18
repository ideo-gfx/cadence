import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, Eyebrow, Icon, cx } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import {
  VIDEO_TYPES, canHandle, categoryLabel, handlerIds, statusLabel, statusTone, ticketRef,
  type Ticket, type TicketFile, type TicketMessage,
} from "@/lib/tickets";
import { HandlerControls, ReplyBox } from "../Controls";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await getProfile();
  if (!me) redirect("/");
  const { id } = await params;
  const db = createAdminClient();
  const { data } = await db.from("tickets").select("*").eq("id", id).maybeSingle();
  const t = data as Ticket | null;
  if (!t) notFound();
  const handler = canHandle(me, t.category);
  if (!handler && t.user_id !== me.id) notFound();

  const [{ data: msgs }, { data: files }] = await Promise.all([
    db.from("ticket_messages").select("*").eq("ticket_id", t.id).order("created_at"),
    db.from("ticket_files").select("*").eq("ticket_id", t.id).order("created_at"),
  ]);
  const messages = ((msgs ?? []) as TicketMessage[]).filter((m) => handler || !m.internal);
  const ids = [...new Set([t.user_id, t.assignee_id, ...messages.map((m) => m.author_id)].filter((x): x is string => !!x))];
  const hids = handler ? await handlerIds(db, t.category) : [];
  const { data: ps } = await db.from("profiles").select("id, full_name").in("id", [...new Set([...ids, ...hids])]);
  const name = new Map((ps ?? []).map((p) => [p.id as string, p.full_name as string]));
  const attachments = (files ?? []) as TicketFile[];

  return (
    <AppShell
      title={`${ticketRef(t.number)} · ${t.title}`}
      description={`${categoryLabel[t.category]} · raised by ${name.get(t.user_id) ?? "a former member"} on ${when(t.created_at)}`}
      actions={<Link href="/tickets/all" className="text-sm text-brand-fg"><Icon name="arrow-left" size={16} className="mr-1 inline align-[-3px]" />All tickets</Link>}
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card className="grid gap-4 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={statusTone[t.status]}>{statusLabel[t.status]}</Badge>
            {t.assignee_id && <span className="text-xs text-muted">Assigned to {name.get(t.assignee_id)}</span>}
          </div>
          <p className="whitespace-pre-wrap text-sm text-fg">{t.description}</p>
          {attachments.length > 0 && (
            <div>
              <Eyebrow>Attachments</Eyebrow>
              <ul className="mt-2 flex flex-wrap gap-2">
                {attachments.map((f) => (
                  <li key={f.id}>
                    <a href={`/tickets/file?id=${f.id}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg border border-line-subtle bg-subtle px-3 py-2 text-xs text-fg-secondary hover:bg-hover">
                      <Icon name={VIDEO_TYPES.includes(f.mime_type) ? "video" : "image"} size={16} />
                      {f.file_name}{f.duration_s ? ` · ${Math.round(Number(f.duration_s))}s` : ""}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="border-t border-line-subtle pt-4">
            <Eyebrow>Conversation</Eyebrow>
            <div className="mt-3 grid gap-3">
              {messages.length === 0 && <p className="text-sm text-muted">No replies yet.</p>}
              {messages.map((m) => {
                const mine = m.author_id === t.user_id;
                return (
                  <div key={m.id} className={cx("max-w-[85%] rounded-xl px-4 py-2.5 text-sm", m.internal ? "border border-dashed border-line bg-inset" : mine ? "bg-subtle" : "ml-auto bg-primary-light")}>
                    <p className="text-2xs text-muted">{name.get(m.author_id ?? "") ?? "Former member"} · {when(m.created_at)}{m.internal && " · internal note"}</p>
                    <p className="whitespace-pre-wrap text-fg">{m.body}</p>
                  </div>
                );
              })}
            </div>
          </div>
          <ReplyBox ticketId={t.id} handler={handler} resolved={t.status === "resolved"} />
        </Card>
        {handler && (
          <Card className="content-start p-5">
            <Eyebrow>Handle this ticket</Eyebrow>
            <div className="mt-3">
              <HandlerControls ticketId={t.id} status={t.status} assigneeId={t.assignee_id} handlers={hids.map((h) => ({ id: h, name: name.get(h) ?? "Unknown" }))} />
            </div>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
