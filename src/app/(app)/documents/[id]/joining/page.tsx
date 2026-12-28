import { Forward } from "@/components/Forward";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, Icon, buttonClass } from "@/components/ui";
import { describeItem, itemStatusLabel, itemStatusTone, loadJoining, rupees, sortItems, type Item, type Joining } from "@/lib/joining";
import { createClient, getProfile } from "@/lib/supabase/server";
import { bgvLabel, bgvTone, dayLabel, fileHref, type Bgv } from "@/lib/vault";
import { BgvControl } from "../../forms";
import { ReviewButtons } from "../../joining-buttons";

/** What the employee typed about one file, so HR can compare it with the file. */
function detail(i: Item, { form, companies }: Joining): string {
  if (i.company_id) {
    const c = companies.find((x) => x.id === i.company_id);
    return c ? `${c.role} · ${dayLabel(c.started_on)} to ${dayLabel(c.ended_on)} · CTC ${rupees(c.ctc)}` : "";
  }
  if (i.slot === "ideo_letter") return `Joined ${dayLabel(form.joined_on)} · CTC ${rupees(form.ideo_ctc)}`;
  return [i.org, i.year].filter(Boolean).join(" · ");
}

export default async function ReviewJoiningPage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  const { id } = await params;
  if (id === profile.id) return <Forward to="/joining" />;
  if (!(profile.is_admin || profile.is_hr || profile.role === "executive")) return <Forward to="/documents" />;
  const supabase = await createClient();
  const [{ data: p }, { data }, { data: bgv }] = await Promise.all([
    supabase.from("profiles").select("full_name, email, employee_code, designation").eq("id", id).maybeSingle(),
    loadJoining(supabase, id),
    supabase.from("bgv_status").select("*").eq("user_id", id).maybeSingle(),
  ]);
  if (!p) notFound();
  const edits = profile.is_admin || profile.is_hr;
  const b = bgv as Bgv | null;
  const files = data ? sortItems(data.items.filter((i) => i.storage_path)) : [];
  const verified = files.filter((i) => i.status === "verified").length;
  return (
    <AppShell
      title={p.full_name || p.email}
      description={[p.employee_code, p.designation, data?.form.submitted_at ? `Submitted ${dayLabel(data.form.submitted_at)}` : "Not submitted yet"].filter(Boolean).join(" · ")}
      actions={<Link href="/documents?tab=joining" className="text-sm text-fg-secondary hover:text-fg"><Icon name="arrow-left" size={16} className="mr-1 inline align-[-3px]" />All joining forms</Link>}
    >
      {!data ? <EmptyState title="No joining form">Send it from the Joining forms tab first.</EmptyState> : (
        <div className="space-y-4">
          <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <div className="font-semibold text-fg">Background verification</div>
              <div className="text-sm text-muted">{verified} of {files.length} files verified. Success unlocks once every file is verified.</div>
            </div>
            {edits ? <BgvControl userId={id} status={b?.status ?? "not_started"} note={b?.note ?? ""} /> : <Badge tone={bgvTone[b?.status ?? "not_started"]}>{bgvLabel[b?.status ?? "not_started"]}</Badge>}
          </Card>
          {data.form.first_company && <p className="text-sm text-muted">IDEO Graphics is their first company.</p>}
          <Card className="overflow-x-auto">
            {files.length === 0 ? <p className="p-5 text-sm text-muted">No files uploaded yet.</p> : (
              <table className="w-full min-w-[48rem] text-sm">
                <thead><tr className="border-b border-line-subtle text-left text-xs text-muted">
                  <th className="px-5 py-3 font-medium">File</th><th className="px-5 py-3 font-medium">Details the employee entered</th>
                  <th className="px-5 py-3 font-medium">Status</th><th /></tr></thead>
                <tbody>{files.map((i) => {
                  const d = describeItem(i, data.companies);
                  return (
                    <tr key={i.id} className="border-b border-line-subtle last:border-0">
                      <td className="px-5 py-3">{d.name}<div className="text-xs text-muted">{d.group}</div></td>
                      <td className="px-5 py-3 text-muted">{detail(i, data)}{i.hr_note && <div className="text-warning">Sent back: {i.hr_note}</div>}</td>
                      <td className="px-5 py-3"><Badge tone={itemStatusTone[i.status]}>{itemStatusLabel[i.status]}</Badge></td>
                      <td className="px-5 py-3"><div className="flex items-center justify-end gap-2">
                        <a href={fileHref(i.storage_path!, `${d.name} · ${d.group}`)} target="_blank" rel="noreferrer" className={buttonClass({ variant: "secondary", size: "sm" })}>View</a>
                        {edits && <ReviewButtons id={i.id} path={i.storage_path!} status={i.status} />}
                      </div></td>
                    </tr>);
                })}</tbody>
              </table>
            )}
          </Card>
        </div>
      )}
    </AppShell>
  );
}
