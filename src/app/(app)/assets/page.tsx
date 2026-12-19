import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, Eyebrow, Notice } from "@/components/ui";
import { SETUP, canManageAssets, companyNotReady, dayMonth, kindLabel, statusLabel, statusTone, type AssetKind, type AssetStatus } from "@/lib/company";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { AckButton, AddAssetForm, RowControls } from "./forms";

type Asset = { id: string; tag: string; name: string; kind: AssetKind; serial: string; purchased_on: string | null; status: AssetStatus; assignee_id: string | null; assigned_on: string | null; acknowledged_at: string | null };

export default async function AssetsPage() {
  const me = await getProfile();
  if (!me) redirect("/");
  const manage = canManageAssets(me);
  const db = createAdminClient();
  const q = db.from("assets").select("*").order("tag");
  const { data, error } = await (manage ? q : q.eq("assignee_id", me.id));
  const ready = !companyNotReady(error);
  const assets = (data ?? []) as Asset[];
  const { data: ppl } = manage ? await db.from("profiles").select("id, full_name").eq("active", true).order("full_name") : { data: [] };
  const people = (ppl ?? []).map((p) => ({ id: p.id as string, name: (p.full_name as string) || "Unnamed" }));
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const count = (s: AssetStatus) => assets.filter((a) => a.status === s).length;

  return (
    <AppShell
      profile={me}
      title={manage ? "Asset register" : "My assets"}
      description={manage ? "Laptops, monitors, phones, ID cards and access items." : "What the company has given you."}
      actions={manage ? <AddAssetForm /> : undefined}
    >
      {!ready && <Notice tone="info">{SETUP}</Notice>}
      {manage && ready && (
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {([["Total", assets.length], ["Assigned", count("assigned")], ["In stock", count("in_stock")], ["In repair", count("in_repair")]] as const).map(([l, n]) => (
            <Card key={l} className="p-4"><Eyebrow>{l}</Eyebrow><div className="mt-1 text-2xl font-semibold text-fg">{n}</div></Card>
          ))}
        </div>
      )}
      {ready && assets.length === 0 ? (
        <EmptyState title={manage ? "No assets yet" : "Nothing assigned to you"}>{manage ? "Add the first asset to start the register." : "When HR hands you something, it shows up here."}</EmptyState>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-line-subtle text-xs text-muted">
                {["Tag", "Item", "Serial", manage ? "Assigned to" : "Since", "Status"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {assets.map((a) => (
                <tr key={a.id} className="border-b border-line-subtle last:border-0 align-top">
                  <td className="px-4 py-3 font-medium text-fg">{a.tag}</td>
                  <td className="px-4 py-3 text-fg-secondary">{a.name}<div className="text-xs text-muted">{kindLabel[a.kind]}</div></td>
                  <td className="px-4 py-3 text-fg-secondary">{a.serial || "—"}</td>
                  <td className="px-4 py-3">
                    {manage ? <RowControls id={a.id} status={a.status} assignee={a.assignee_id} people={people} /> : <span className="text-fg-secondary">{a.assigned_on ? dayMonth(a.assigned_on) : "—"}</span>}
                    {manage && a.assignee_id && <div className="mt-1 text-xs text-muted">{nameOf.get(a.assignee_id)} · {a.acknowledged_at ? "confirmed" : "not yet confirmed"}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={statusTone[a.status]}>{statusLabel[a.status]}</Badge>
                    {!manage && !a.acknowledged_at && <div className="mt-2"><AckButton id={a.id} /></div>}
                    {!manage && a.acknowledged_at && <div className="mt-1 text-xs text-muted">You confirmed this</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </AppShell>
  );
}
