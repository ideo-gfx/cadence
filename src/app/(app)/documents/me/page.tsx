import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { BgvProgress } from "@/components/BgvProgress";
import { Badge, Card, buttonClass } from "@/components/ui";
import { describeItem, itemStatusLabel, itemStatusTone, loadJoining, sortItems } from "@/lib/joining";
import { createClient, getProfile } from "@/lib/supabase/server";
import { fileHref, type Bgv } from "@/lib/vault";
import { PersonVault } from "../PersonVault";
import { Policies } from "../Policies";

export default async function MyDocumentsPage() {
  const profile = await getProfile();
  if (!profile) redirect("/");
  const supabase = await createClient();
  const [{ data: joining }, { data: bgv }] = await Promise.all([
    loadJoining(supabase, profile.id),
    supabase.from("bgv_status").select("*").eq("user_id", profile.id).maybeSingle(),
  ]);
  const files = joining ? sortItems(joining.items.filter((i) => i.storage_path)) : [];
  return (
    <AppShell title="My documents" description="Your files and background verification. If something HR added is wrong, raise an issue.">
      {joining && (
        <div className="mb-5 space-y-5">
          <BgvProgress data={joining} bgv={bgv as Bgv | null} />
          {files.length > 0 && (
            <Card className="overflow-x-auto">
              <div className="px-5 pt-4"><h3 className="font-semibold text-fg">Joining documents</h3>
                <p className="text-sm text-muted">The files you uploaded in your joining form.</p></div>
              <table className="mt-2 w-full min-w-[40rem] text-sm">
                <thead><tr className="border-b border-line-subtle text-left text-xs text-muted">
                  <th className="px-5 py-2.5 font-medium">Document</th><th className="px-5 py-2.5 font-medium">Status</th>
                  <th className="px-5 py-2.5 font-medium">Note from HR</th><th /></tr></thead>
                <tbody>{files.map((i) => {
                  const d = describeItem(i, joining.companies);
                  return (
                    <tr key={i.id} className="border-b border-line-subtle last:border-0">
                      <td className="px-5 py-3">{d.name}<div className="text-xs text-muted">{d.group}</div></td>
                      <td className="px-5 py-3"><Badge tone={itemStatusTone[i.status]}>{itemStatusLabel[i.status]}</Badge></td>
                      <td className="px-5 py-3 text-muted">{i.hr_note}</td>
                      <td className="px-5 py-3"><div className="flex justify-end gap-2">
                        <a href={fileHref(i.storage_path!, d.name)} target="_blank" rel="noreferrer" className={buttonClass({ variant: "secondary", size: "sm" })}>View</a>
                        {i.status === "returned" && <Link href="/joining" className={buttonClass({ size: "sm" })}>Upload again</Link>}
                      </div></td>
                    </tr>);
                })}</tbody>
              </table>
            </Card>
          )}
        </div>
      )}
      <PersonVault userId={profile.id} editable={false} own hideBgv={!!joining} />
      <div className="mt-8"><Policies editable={false} /></div>
    </AppShell>
  );
}
