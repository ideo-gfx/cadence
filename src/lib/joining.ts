import type { SupabaseClient } from "@supabase/supabase-js";
import { vaultNotReady } from "@/lib/vault";

// Joining form (migration 0046). Every write goes through the database functions there.
export type FormStatus = "sent" | "draft" | "submitted" | "returned";
export type ItemStatus = "draft" | "submitted" | "verified" | "returned";
export type Slot = "aadhaar" | "passport" | "sslc" | "puc" | "ug" | "pg" | "cert" | "exp_offer" | "exp_relieving" | "ideo_letter";

export type JoiningForm = {
  user_id: string;
  status: FormStatus;
  first_company: boolean;
  joined_on: string | null;
  ideo_ctc: number | null;
  consent_at: string | null;
  sent_at: string;
  submitted_at: string | null;
  updated_at: string;
};
export type Company = {
  id: string;
  user_id: string;
  company: string;
  role: string;
  started_on: string | null;
  ended_on: string | null;
  ctc: number | null;
};
export type Item = {
  id: string;
  user_id: string;
  slot: Slot;
  company_id: string | null;
  title: string;
  org: string;
  year: number | null;
  storage_path: string | null;
  file_name: string | null;
  status: ItemStatus;
  hr_note: string;
};
export type Joining = { form: JoiningForm; companies: Company[]; items: Item[] };

export const slotLabel: Record<Slot, string> = {
  aadhaar: "Aadhaar",
  passport: "Passport",
  sslc: "SSLC (10th)",
  puc: "12th / PUC / Diploma",
  ug: "UG degree",
  pg: "PG degree",
  cert: "Certification",
  exp_offer: "Offer or appraisal letter",
  exp_relieving: "Relieving letter",
  ideo_letter: "IDEO offer or appraisal letter",
};
const ORDER = Object.keys(slotLabel) as Slot[];

export const itemStatusLabel: Record<ItemStatus, string> = {
  draft: "Not submitted",
  submitted: "Under verification",
  verified: "Verified",
  returned: "Sent back",
};
export const itemStatusTone = { draft: "neutral", submitted: "info", verified: "success", returned: "warning" } as const;

export const isOpen = (f: JoiningForm) => f.status === "sent" || f.status === "draft";
/** Waiting on the employee: not submitted yet, or HR sent something back. */
export const needsEmployee = (f: JoiningForm) => f.status !== "submitted";

export const rupees = (n: number | null) => (n === null || n === undefined ? "—" : `₹${Number(n).toLocaleString("en-IN")}`);

/** A file's name and where it belongs, for tables. */
export function describeItem(i: Item, companies: Company[]): { name: string; group: string } {
  if (i.slot === "cert") return { name: i.title || "Certification", group: "Certification" };
  if (i.company_id) return { name: slotLabel[i.slot], group: companies.find((c) => c.id === i.company_id)?.company || "Previous company" };
  const group = i.slot === "aadhaar" || i.slot === "passport" ? "ID proof" : i.slot === "ideo_letter" ? "IDEO Graphics" : "Education";
  return { name: slotLabel[i.slot], group };
}

export const sortItems = (items: Item[]) => [...items].sort((a, b) => ORDER.indexOf(a.slot) - ORDER.indexOf(b.slot));

/** Required files: how many are in, out of how many. */
export function progress({ form, companies, items }: Joining): { done: number; total: number; left: number } {
  const have = (slot: Slot, company: string | null = null) => items.some((i) => i.slot === slot && i.company_id === company && i.storage_path);
  const need: boolean[] = (["aadhaar", "sslc", "puc", "ug", "ideo_letter"] as Slot[]).map((s) => have(s));
  if (!form.first_company) {
    if (companies.length === 0) need.push(false, false);
    for (const c of companies) need.push(have("exp_offer", c.id), have("exp_relieving", c.id));
  }
  const done = need.filter(Boolean).length;
  return { done, total: need.length, left: need.length - done };
}

/** The required files still to upload, named for people. Matches what progress() counts. */
export function missingFiles({ form, companies, items }: Joining): { title: string; detail?: string }[] {
  const have = (slot: Slot, company: string | null = null) => items.some((i) => i.slot === slot && i.company_id === company && i.storage_path);
  const out: { title: string; detail?: string }[] = (["aadhaar", "sslc", "puc", "ug", "ideo_letter"] as Slot[])
    .filter((s) => !have(s))
    .map((s) => ({ title: slotLabel[s] }));
  if (!form.first_company) {
    if (companies.length === 0) out.push({ title: "Previous company letters", detail: "Or tick that IDEO is your first company." });
    for (const c of companies)
      for (const s of ["exp_offer", "exp_relieving"] as Slot[])
        if (!have(s, c.id)) out.push({ title: slotLabel[s], detail: c.company || "Previous company" });
  }
  return out;
}

/** One person's form. `ready` is false until migration 0046 has run. */
export async function loadJoining(supabase: SupabaseClient, userId: string): Promise<{ ready: boolean; data: Joining | null }> {
  const [form, companies, items] = await Promise.all([
    supabase.from("joining_forms").select("*").eq("user_id", userId).maybeSingle(),
    supabase.from("joining_companies").select("*").eq("user_id", userId).order("created_at"),
    supabase.from("joining_items").select("*").eq("user_id", userId).order("created_at"),
  ]);
  if (vaultNotReady(form.error)) return { ready: false, data: null };
  if (!form.data) return { ready: true, data: null };
  return {
    ready: true,
    data: { form: form.data as JoiningForm, companies: (companies.data ?? []) as Company[], items: (items.data ?? []) as Item[] },
  };
}
