import { Card } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import { dayLabel, fileHref, type VaultDoc } from "@/lib/vault";
import { RemoveButton, UploadForm } from "./forms";

/** Company-wide policies. Everyone views; HR and admins upload. */
export async function Policies({ editable }: { editable: boolean }) {
  const supabase = await createClient();
  const { data } = await supabase.from("vault_documents").select("*").is("user_id", null).order("created_at", { ascending: false });
  const docs = (data ?? []) as VaultDoc[];
  return (
    <Card className="overflow-x-auto">
      <div className="px-5 pt-4"><h3 className="font-semibold text-fg">Company policies</h3>
        <p className="text-sm text-muted">Handbook, leave policy and other documents for everyone.</p></div>
      {docs.length === 0 ? <p className="px-5 py-6 text-sm text-muted">No policies uploaded yet.</p> : (
        <table className="mt-2 w-full text-sm"><tbody>{docs.map((d) => (
          <tr key={d.id} className="border-t border-line-subtle">
            <td className="px-5 py-3">{d.title}</td><td className="px-5 py-3 text-muted">{dayLabel(d.created_at)}</td>
            <td className="px-5 py-3"><div className="flex justify-end gap-2">
              <a href={fileHref(d.storage_path, d.title)} target="_blank" rel="noreferrer" className="rounded-lg border border-control px-3 py-1 text-sm hover:bg-hover">View</a>
              {editable && <RemoveButton id={d.id} />}</div></td>
          </tr>))}</tbody></table>
      )}
      {editable && <UploadForm userId={null} />}
    </Card>
  );
}
