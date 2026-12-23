import type { Profile } from "@/lib/supabase/server";

export type TicketCategory = "bug" | "attendance" | "leave" | "payroll" | "access" | "suggestion" | "other";
export type TicketStatus = "open" | "in_progress" | "resolved";

export type Ticket = {
  id: string;
  number: number;
  user_id: string;
  category: TicketCategory;
  title: string;
  description: string;
  status: TicketStatus;
  assignee_id: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
};
export type TicketMessage = { id: string; ticket_id: string; author_id: string | null; body: string; internal: boolean; created_at: string };
export type TicketFile = { id: string; ticket_id: string; storage_path: string; file_name: string; mime_type: string; size_bytes: number; duration_s: number | null };

export const categoryLabel: Record<TicketCategory, string> = {
  bug: "Bug in Cadence",
  attendance: "Attendance / timesheet",
  leave: "Leave",
  payroll: "Payroll",
  access: "Access / login",
  suggestion: "Suggestion",
  other: "Other",
};
export const categories = Object.keys(categoryLabel) as TicketCategory[];
export const statusLabel: Record<TicketStatus, string> = { open: "Open", in_progress: "In progress", resolved: "Resolved" };
export const statusTone = { open: "info", in_progress: "warning", resolved: "success" } as const;
export const ticketRef = (n: number) => `TKT-${String(n).padStart(4, "0")}`;

/** Limits, shown in the form and checked again on the server. */
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
export const MAX_VIDEO_SECONDS = 30;
export const MAX_FILES = 3;
export const REOPEN_DAYS = 7;

/** The Cadence builder. Handles every app issue next to the admins, even without admin access. */
export const APP_HANDLER_EMAIL = "akshay.p@ideogfx.com";
/** Payroll and leave tickets also go to HR. */
const HR_CATEGORIES: TicketCategory[] = ["payroll", "leave"];

/** Can this person work on tickets in this category (see them, reply, assign, resolve)? */
export function canHandle(p: Pick<Profile, "is_admin" | "is_hr" | "email" | "role">, category: TicketCategory): boolean {
  if (p.is_admin || p.role === "executive") return true; // admin and leadership handle every category
  if (HR_CATEGORIES.includes(category)) return p.is_hr;
  return p.email.toLowerCase() === APP_HANDLER_EMAIL;
}
/** Handles at least some category, so sees the queue. */
export const isHandler = (p: Pick<Profile, "is_admin" | "is_hr" | "email" | "role">) =>
  p.is_admin || p.role === "executive" || p.is_hr || p.email.toLowerCase() === APP_HANDLER_EMAIL;
/** The categories a handler is responsible for. */
export const handledCategories = (p: Pick<Profile, "is_admin" | "is_hr" | "email" | "role">) => categories.filter((c) => canHandle(p, c));

/** Profile ids that should hear about a new ticket in this category. */
export async function handlerIds(db: import("@supabase/supabase-js").SupabaseClient, category: TicketCategory): Promise<string[]> {
  const { data } = await db.from("profiles").select("id, email, is_admin, is_hr, role").eq("active", true);
  return (data ?? [])
    .filter((p) => canHandle({ is_admin: !!p.is_admin, is_hr: !!p.is_hr, email: String(p.email), role: p.role }, category))
    .map((p) => p.id as string);
}

export const ticketsNotReady = (e: { message?: string } | null | undefined) => !!e?.message && /tickets|ticket_/.test(e.message) && /does not exist|schema cache/.test(e.message);
