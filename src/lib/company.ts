import type { Profile } from "@/lib/supabase/server";

export type AnnouncementCategory = "company" | "policy" | "event";
export const categoryLabel: Record<AnnouncementCategory, string> = { company: "Company", policy: "Policy", event: "Event" };
export const REACTIONS = ["👍", "👏", "😀", "🎉"] as const;

export type AssetKind = "laptop" | "monitor" | "phone" | "id_card" | "access" | "other";
export type AssetStatus = "in_stock" | "assigned" | "in_repair" | "retired";
export const kindLabel: Record<AssetKind, string> = {
  laptop: "Laptop", monitor: "Monitor", phone: "Phone", id_card: "ID card", access: "Access item", other: "Other",
};
export const statusLabel: Record<AssetStatus, string> = {
  in_stock: "In stock", assigned: "Assigned", in_repair: "In repair", retired: "Retired",
};
export const statusTone = { in_stock: "info", assigned: "success", in_repair: "warning", retired: "neutral" } as const;

/** Admin, HR and Leadership post announcements. */
export const canPost = (p: Pick<Profile, "is_admin" | "is_hr" | "role">) => p.is_admin || p.is_hr || p.role === "executive";
/** Admin and HR keep the asset register. */
export const canManageAssets = (p: Pick<Profile, "is_admin" | "is_hr">) => p.is_admin || p.is_hr;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

/** Days from `today` (YYYY-MM-DD) until the next month/day of `iso`, 0 = today. */
export function daysUntilAnnual(iso: string, today: string): number {
  const [ty, tm, td] = today.split("-").map(Number);
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  const t0 = Date.UTC(ty, tm - 1, td);
  let next = Date.UTC(ty, m - 1, d);
  if (next < t0) next = Date.UTC(ty + 1, m - 1, d);
  return Math.round((next - t0) / 86400000);
}

export type Occasion = { id: string; name: string; initials: string; kind: "birthday" | "anniversary"; days: number; label: string };

export const initialsOf = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

/** Birthdays and work anniversaries in the next `window` days, soonest first. */
export function upcomingOccasions(
  people: { id: string; full_name: string; birthday?: string | null; hide_birthday?: boolean; joined_on?: string | null }[],
  today: string,
  window = 14,
): Occasion[] {
  const out: Occasion[] = [];
  for (const p of people) {
    const name = p.full_name || "Someone";
    if (p.birthday && !p.hide_birthday) {
      const days = daysUntilAnnual(p.birthday, today);
      if (days <= window)
        out.push({ id: p.id, name, initials: initialsOf(name), kind: "birthday", days, label: `Birthday · ${days === 0 ? "Today 🎉" : dayMonth(p.birthday)}` });
    }
    if (p.joined_on && p.joined_on < today) {
      const days = daysUntilAnnual(p.joined_on, today);
      if (days <= window) {
        const [ty, tm, td] = today.split("-").map(Number);
        const years = new Date(Date.UTC(ty, tm - 1, td + days)).getUTCFullYear() - Number(p.joined_on.slice(0, 4));
        if (years >= 1)
          out.push({ id: p.id, name, initials: initialsOf(name), kind: "anniversary", days, label: `${years} year${years === 1 ? "" : "s"} at IDEO · ${days === 0 ? "Today" : dayMonth(p.joined_on)}` });
      }
    }
  }
  return out.sort((a, b) => a.days - b.days || a.name.localeCompare(b.name));
}

export const companyNotReady = (e: { message?: string } | null | undefined) =>
  !!e && /relation .* does not exist|schema cache|could not find the table|column .* does not exist/i.test(e.message ?? "");
export const SETUP = "Run supabase/migrations/0039_announcements_assets.sql in the Supabase SQL Editor to switch this on.";
