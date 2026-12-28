import { createAdminClient } from "@/lib/supabase/admin";
import { chatEnabled, sendChatMessage } from "@/lib/gchat";
import { siteUrl } from "@/lib/email";
import { sendPush } from "@/lib/push";

export type NotifyCategory = "timesheet" | "leave" | "profile" | "payroll" | "attendance" | "documents" | "expenses" | "reminder" | "system";

/** Categories a person can switch off in Settings, with the wording shown there. */
export const OPTIONAL_CATEGORIES: { key: Exclude<NotifyCategory, "reminder" | "system">; label: string; hint: string }[] = [
  { key: "timesheet", label: "Timesheets", hint: "Approved, sent back, or a teammate submitted one." },
  { key: "leave", label: "Leave", hint: "Requests, approvals and declines." },
  { key: "profile", label: "Profile changes", hint: "Decisions on name, ID or designation requests." },
  { key: "payroll", label: "Payroll", hint: "Payslip released." },
  { key: "attendance", label: "Attendance", hint: "Regularisation requests and decisions." },
  { key: "documents", label: "Documents", hint: "Disputes, verification status, expiries." },
  { key: "expenses", label: "Expenses", hint: "Claims to review, decisions and payments." },
];

/** The 9 AM email digest. Shown in Settings as its own switch; stored like a category. */
export const EMAIL_DIGEST = { key: "email_digest", label: "Daily email digest", hint: "One email at 9:45 AM with alerts you haven't opened. Never includes payroll." };

/** Fixed defaults: shown in Settings, but only a manager can change them. */
export const LOCKED_ALERTS = [
  { label: "Login alert", hint: "Sent when you sign in." },
  { label: "Logout alert", hint: "Sent when you check out or sign out." },
  { label: "Timesheet reminder, 7 PM", hint: "On working days when today's timesheet is not submitted." },
];

type Alert = { category: NotifyCategory; title: string; body?: string; href?: string };

/**
 * Writes an in-app alert for each person, skipping anyone who switched the category off.
 * Never throws: a failed alert must not fail the action that caused it.
 */
export async function notify(userIds: (string | null | undefined)[], alert: Alert, exceptUserId?: string) {
  try {
    const ids = [...new Set(userIds.filter((u): u is string => !!u && u !== exceptUserId))];
    if (ids.length === 0) return;
    const db = createAdminClient();
    let targets = ids;
    if (alert.category !== "reminder" && alert.category !== "system") {
      const { data } = await db
        .from("notification_prefs")
        .select("user_id")
        .in("user_id", ids)
        .eq("category", alert.category)
        .eq("enabled", false);
      const off = new Set((data ?? []).map((r) => r.user_id as string));
      targets = ids.filter((i) => !off.has(i));
    }
    if (targets.length === 0) return;
    await db.from("notifications").insert(
      targets.map((user_id) => ({ user_id, category: alert.category, title: alert.title, body: alert.body ?? "", href: alert.href ?? null })),
    );
    await Promise.all([sendPush(db, targets, alert), sendToChat(db, targets, alert)]);
  } catch (e) {
    console.error("[notify] failed:", e);
  }
}

/** Also DMs the alert in Google Chat to people who linked the bot. Locked reminders ignore the Chat switch. */
async function sendToChat(db: ReturnType<typeof createAdminClient>, userIds: string[], alert: Alert) {
  if (!chatEnabled()) return;
  const { data } = await db.from("chat_links").select("user_id, space_name, enabled").in("user_id", userIds);
  const locked = alert.category === "reminder" || alert.category === "system";
  const text = [`*${alert.title}*`, alert.body, alert.href ? `<${siteUrl()}${alert.href}|Open in Cadence>` : ""].filter(Boolean).join("\n");
  await Promise.all(
    (data ?? [])
      .filter((l) => locked || l.enabled)
      .map(async (l) => {
        const err = await sendChatMessage(l.space_name as string, text);
        if (err) console.error("[chat] send failed:", err);
      }),
  );
}

/** Who approves this person's timesheet and leave: their manager, and any backup approver today. */
export async function approversOf(userId: string): Promise<string[]> {
  const db = createAdminClient();
  const { data: p } = await db.from("profiles").select("manager_id").eq("id", userId).single();
  const manager = p?.manager_id as string | null | undefined;
  if (!manager) return [];
  const today = new Date().toISOString().slice(0, 10);
  const { data: d } = await db.from("approval_delegates").select("delegate_id, starts_on, ends_on").eq("manager_id", manager);
  const backups = (d ?? []).filter((r) => (!r.starts_on || r.starts_on <= today) && (!r.ends_on || r.ends_on >= today)).map((r) => r.delegate_id as string);
  return [manager, ...backups];
}

export async function hrUsers(): Promise<string[]> {
  const { data } = await createAdminClient().from("profiles").select("id").eq("is_hr", true).eq("active", true);
  return (data ?? []).map((r) => r.id as string);
}

export async function dayOwners(ids: string[]): Promise<{ id: string; user_id: string; work_date: string }[]> {
  const { data } = await createAdminClient().from("days").select("id, user_id, work_date").in("id", ids);
  return (data ?? []) as { id: string; user_id: string; work_date: string }[];
}

export async function leaveOf(id: string) {
  const { data } = await createAdminClient().from("leave_requests").select("user_id, starts_on, ends_on").eq("id", id).single();
  return data as { user_id: string; starts_on: string; ends_on: string } | null;
}

export async function nameOf(userId: string): Promise<string> {
  const { data } = await createAdminClient().from("profiles").select("full_name, email").eq("id", userId).single();
  return (data?.full_name as string) || (data?.email as string) || "Someone";
}

export const fmtDate = (iso: string) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
