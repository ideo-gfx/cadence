import Link from "next/link";
import { Badge, Card, buttonClass } from "@/components/ui";
import { progress, type Joining } from "@/lib/joining";
import { bgvLabel, bgvTone, dayLabel, type Bgv } from "@/lib/vault";

/** Where someone's background verification stands. Shown on Home and My documents. */
export function BgvProgress({ data, bgv }: { data: Joining; bgv: Bgv | null }) {
  const { form, items } = data;
  const { left } = progress(data);
  const returned = items.filter((i) => i.status === "returned").length;
  const verified = items.filter((i) => i.status === "verified").length;
  const status = bgv?.status ?? "not_started";
  const waiting = form.status !== "submitted";
  const decided = !waiting && (status === "success" || status === "failed");
  const badge = waiting
    ? { text: form.status === "returned" ? "Action needed" : "Locked", tone: form.status === "returned" ? ("warning" as const) : ("neutral" as const) }
    : { text: status === "success" ? "Verified" : bgvLabel[status], tone: bgvTone[status] };
  const body = form.status === "returned"
    ? returned ? `HR sent ${returned === 1 ? "a file" : `${returned} files`} back.` : "Submit your fixed files again."
    : waiting
      ? left ? `${left} ${left === 1 ? "file" : "files"} left to upload in your joining form.` : "All files are in. Submit the form to start verification."
      : status === "success" ? `Completed on ${dayLabel(bgv!.updated_at)}.`
      : status === "failed" ? "Please speak to HR."
      : `HR is checking your documents. ${verified} of ${items.length} verified.`;
  // Which of the three stages is current; 3 means all done.
  const stage = status === "success" ? 3 : 1;
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold text-fg">Background verification</h3>
        <Badge tone={badge.tone}>{badge.text}</Badge>
      </div>
      <p className="mt-1 text-sm text-muted">{body}</p>
      {!waiting && !(decided && status === "failed") && (
        <div className="mt-4 flex gap-3">
          {["Documents submitted", "Under verification", "Verified"].map((label, i) => (
            <div key={label} className="flex-1">
              <div className={`h-1.5 rounded-full ${i < stage ? "bg-success" : i === stage ? "bg-primary" : "bg-subtle"}`} />
              <p className={`mt-1.5 text-xs ${i <= stage ? "text-fg" : "text-muted"}`}>{label}</p>
            </div>
          ))}
        </div>
      )}
      {waiting && <Link href="/joining" className={`${buttonClass({ size: "sm" })} mt-3`}>{form.status === "returned" ? "Fix and resubmit" : "Continue the form"}</Link>}
    </Card>
  );
}
