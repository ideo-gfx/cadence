import type { SupabaseClient } from "@supabase/supabase-js";

export type DocType = "offer_letter" | "id_proof" | "address_proof" | "certificate" | "contract" | "policy" | "other";
export type VaultDoc = {
  id: string;
  user_id: string | null;
  doc_type: DocType;
  title: string;
  expiry_on: string | null;
  storage_path: string;
  file_name: string;
  size_bytes: number;
  created_at: string;
};
export type VaultEntry = {
  id: string;
  user_id: string;
  kind: "education" | "experience";
  title: string;
  org: string;
  started_on: string | null;
  ended_on: string | null;
  storage_path: string | null;
  file_name: string | null;
};
export type DisputeStatus = "open" | "in_review" | "resolved";
export type Dispute = {
  id: string;
  user_id: string;
  ref_kind: string;
  ref_id: string | null;
  ref_label: string;
  message: string;
  status: DisputeStatus;
  hr_note: string;
  created_at: string;
};
export type BgvStatus = "not_started" | "in_progress" | "success" | "failed";
export type Bgv = { user_id: string; status: BgvStatus; note: string; updated_at: string };

export const docTypeLabel: Record<DocType, string> = {
  offer_letter: "Offer letter",
  id_proof: "ID proof",
  address_proof: "Address proof",
  certificate: "Certificate",
  contract: "Contract / NDA",
  policy: "Policy",
  other: "Other",
};
export const personDocTypes = (Object.keys(docTypeLabel) as DocType[]).filter((t) => t !== "policy");
export const bgvLabel: Record<BgvStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  success: "Success",
  failed: "Failed",
};
export const bgvTone = { not_started: "neutral", in_progress: "secondary", success: "success", failed: "danger" } as const;
export const disputeLabel: Record<DisputeStatus, string> = { open: "Open", in_review: "In review", resolved: "Resolved" };
export const disputeTone = { open: "danger", in_review: "warning", resolved: "success" } as const;

export const MAX_BYTES = 10 * 1024 * 1024;
export const ALLOWED = ["application/pdf", "image/jpeg", "image/png"];

const MISSING = /relation .* does not exist|schema cache|Could not find the table/i;
/** True while migration 0021 has not been run. */
export const vaultNotReady = (e: { message?: string } | null | undefined) => !!e && MISSING.test(e.message ?? "");

export const fileHref = (path: string, label: string) =>
  `/documents/file?path=${encodeURIComponent(path)}&label=${encodeURIComponent(label)}`;

export const dayLabel = (d: string | null) =>
  d ? new Date(d.length === 10 ? d + "T00:00:00" : d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";
export const monthYear = (d: string | null) =>
  d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { month: "short", year: "numeric" }) : "";
export const period = (e: { started_on: string | null; ended_on: string | null }) =>
  e.started_on || e.ended_on ? `${monthYear(e.started_on) || "?"} – ${e.ended_on ? monthYear(e.ended_on) : "Present"}` : "—";

/** Days until an expiry date, or null. */
export function daysLeft(expiry: string | null, today: string): number | null {
  if (!expiry) return null;
  return Math.round((Date.parse(expiry) - Date.parse(today)) / 86400000);
}

export async function loadPerson(supabase: SupabaseClient, userId: string) {
  const [docs, entries, disputes, bgv] = await Promise.all([
    supabase.from("vault_documents").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    supabase.from("vault_entries").select("*").eq("user_id", userId).order("started_on", { ascending: false, nullsFirst: false }),
    supabase.from("vault_disputes").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    supabase.from("bgv_status").select("*").eq("user_id", userId).maybeSingle(),
  ]);
  return {
    ready: !vaultNotReady(docs.error ?? entries.error ?? disputes.error ?? bgv.error),
    docs: (docs.data ?? []) as VaultDoc[],
    entries: (entries.data ?? []) as VaultEntry[],
    disputes: (disputes.data ?? []) as Dispute[],
    bgv: (bgv.data ?? null) as Bgv | null,
  };
}
