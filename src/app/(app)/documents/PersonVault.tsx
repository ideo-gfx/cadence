import { Badge, Card, EmptyState } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import { teamToday } from "@/lib/workday";
import {
  bgvLabel, bgvTone, dayLabel, daysLeft, disputeLabel, disputeTone, docTypeLabel, fileHref, loadPerson, period,
} from "@/lib/vault";
import { BgvControl, EntryForm, RaiseIssue, RemoveButton, UploadForm } from "./forms";

const SETUP = "Run supabase/migrations/0021_documents_vault.sql once in the Supabase SQL Editor, then refresh this page.";

/** One person's vault. HR and admins edit; the person themselves only views and raises issues. */
export async function PersonVault({ userId, editable, own, hideBgv = false }: { userId: string; editable: boolean; own: boolean; hideBgv?: boolean }) {
  const supabase = await createClient();
  const v = await loadPerson(supabase, userId);
  if (!v.ready) return <EmptyState title="The vault isn't switched on yet">{SETUP}</EmptyState>;
  const today = teamToday();
  const open = new Set(v.disputes.filter((d) => d.status !== "resolved").map((d) => d.ref_id));
  const education = v.entries.filter((e) => e.kind === "education");
  const experience = v.entries.filter((e) => e.kind === "experience");
  const status = v.bgv?.status ?? "not_started";
  const view = (path: string, label: string) => (
    <a href={fileHref(path, label)} target="_blank" rel="noreferrer" className="rounded-lg border border-control px-3 py-1 text-sm hover:bg-hover">View</a>
  );
  const issue = (kind: "document" | "entry", id: string, label: string) =>
    own ? open.has(id) ? <Badge tone="danger">Issue open</Badge> : <RaiseIssue kind={kind} refId={id} label={label} /> : null;

  return (
    <div className="space-y-5">
      {!hideBgv && <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <div className="font-semibold text-fg">Background verification (BGV)</div>
          <div className="mt-0.5 text-sm text-muted">
            {v.bgv ? `Updated ${dayLabel(v.bgv.updated_at)}` : "Not recorded yet"}{v.bgv?.note ? ` · ${v.bgv.note}` : ""}{!editable && " · Handled by HR"}
          </div>
        </div>
        {editable ? <BgvControl userId={userId} status={status} note={v.bgv?.note ?? ""} /> : <Badge tone={bgvTone[status]}>{bgvLabel[status]}</Badge>}
      </Card>}

      <Card className="overflow-x-auto">
        <div className="px-5 pt-4"><h3 className="font-semibold text-fg">Documents</h3>
          <p className="text-sm text-muted">{editable ? "Uploaded by HR. The employee can view only." : "Kept by HR. View only."}</p></div>
        {v.docs.length === 0 ? <p className="px-5 py-6 text-sm text-muted">No documents yet.</p> : (
          <table className="mt-2 w-full min-w-[40rem] text-sm">
            <thead><tr className="border-b border-line-subtle text-left text-xs text-muted">
              <th className="px-5 py-2.5 font-medium">Type</th><th className="px-5 py-2.5 font-medium">Title</th>
              <th className="px-5 py-2.5 font-medium">Expiry</th><th className="px-5 py-2.5 font-medium">Added</th><th /></tr></thead>
            <tbody>{v.docs.map((d) => {
              const left = daysLeft(d.expiry_on, today);
              return (
                <tr key={d.id} className="border-b border-line-subtle last:border-0">
                  <td className="px-5 py-3">{docTypeLabel[d.doc_type]}</td>
                  <td className="px-5 py-3">{d.title}</td>
                  <td className="px-5 py-3">{d.expiry_on ? <Badge tone={left! < 0 ? "danger" : left! <= 30 ? "warning" : "neutral"}>{dayLabel(d.expiry_on)}{left! < 0 ? " · expired" : ""}</Badge> : "—"}</td>
                  <td className="px-5 py-3 text-muted">{dayLabel(d.created_at)}</td>
                  <td className="px-5 py-3"><div className="flex flex-wrap items-start justify-end gap-2">{view(d.storage_path, d.title)}{issue("document", d.id, d.title)}{editable && <RemoveButton id={d.id} />}</div></td>
                </tr>);
            })}</tbody>
          </table>
        )}
        {editable && <UploadForm userId={userId} />}
      </Card>

      {([["Education", "education", education], ["Experience", "experience", experience]] as const).map(([title, kind, rows]) => (
        <Card key={kind} className="overflow-x-auto">
          <div className="px-5 pt-4"><h3 className="font-semibold text-fg">{title}</h3>
            <p className="text-sm text-muted">{kind === "education" ? "One entry per qualification." : "One entry per company, latest first."}</p></div>
          {rows.length === 0 ? <p className="px-5 py-6 text-sm text-muted">Nothing added yet.</p> : (
            <table className="mt-2 w-full min-w-[40rem] text-sm">
              <thead><tr className="border-b border-line-subtle text-left text-xs text-muted">
                <th className="px-5 py-2.5 font-medium">{kind === "education" ? "Qualification" : "Role"}</th>
                <th className="px-5 py-2.5 font-medium">{kind === "education" ? "Institution" : "Company"}</th>
                <th className="px-5 py-2.5 font-medium">Period</th><th /></tr></thead>
              <tbody>{rows.map((e) => (
                <tr key={e.id} className="border-b border-line-subtle last:border-0">
                  <td className="px-5 py-3">{e.title}</td><td className="px-5 py-3">{e.org}</td><td className="px-5 py-3 text-muted">{period(e)}</td>
                  <td className="px-5 py-3"><div className="flex flex-wrap items-start justify-end gap-2">
                    {e.storage_path && view(e.storage_path, `${e.title} · ${e.org}`)}{issue("entry", e.id, `${title} · ${e.org}`)}{editable && <RemoveButton id={e.id} entry />}</div></td>
                </tr>))}</tbody>
            </table>
          )}
          {editable && <EntryForm userId={userId} kind={kind} />}
        </Card>
      ))}

      {v.disputes.length > 0 && (
        <Card className="overflow-x-auto">
          <div className="px-5 pt-4"><h3 className="font-semibold text-fg">{own ? "Your issues" : "Issues raised"}</h3></div>
          <table className="mt-2 w-full min-w-[36rem] text-sm"><tbody>{v.disputes.map((d) => (
            <tr key={d.id} className="border-t border-line-subtle">
              <td className="px-5 py-3"><div>{d.ref_label || "General"}</div><div className="text-muted">{d.message}</div>{d.hr_note && <div className="mt-1 text-fg-secondary">HR: {d.hr_note}</div>}</td>
              <td className="px-5 py-3 text-right"><Badge tone={disputeTone[d.status]}>{disputeLabel[d.status]}</Badge></td>
            </tr>))}</tbody></table>
        </Card>
      )}
    </div>
  );
}
