import type { SupabaseClient } from "@supabase/supabase-js";
import { esc, siteUrl } from "./email";
import { mailButton, mailLayout, mailRows } from "./email-template";
import { addDays, formatDay, isWorkingDay } from "./workday";

// Month-end timesheet reminder: on the last working day of the month, everyone with an open
// day (no timesheet, draft, sent back) or days still waiting for their manager gets one mail.

export type OpenDay = { date: string; kind: "missing" | "draft" | "returned" | "waiting" };

const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
const monthEnd = (d: string) => {
  const [y, m] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/** True when no working day (Mon-Fri, not a holiday) is left in the month after today, and today is one. */
export function isLastWorkingDayOfMonth(today: string, holidays: Set<string>) {
  const works = (d: string) => isWorkingDay(d) && !holidays.has(d);
  if (!works(today)) return false;
  for (let d = addDays(today, 1); d <= monthEnd(today); d = addDays(d, 1)) if (works(d)) return false;
  return true;
}

/** Working days of the month before today that still need the person's or their manager's attention. */
export function openDays(args: {
  today: string;
  holidays: Set<string>;
  joinedOn?: string | null;
  lastWorkingDay?: string | null;
  days: { work_date: string; state: string; status: string }[];
  leave: { starts_on: string; ends_on: string }[];
}): OpenDay[] {
  const { today, holidays, joinedOn, lastWorkingDay, leave } = args;
  const byDate = new Map(args.days.map((d) => [d.work_date, d]));
  const out: OpenDay[] = [];
  for (let d = monthStart(today); d < today; d = addDays(d, 1)) {
    if (!isWorkingDay(d) || holidays.has(d)) continue;
    if (joinedOn && joinedOn > d) continue;
    if (lastWorkingDay && lastWorkingDay < d) continue;
    if (leave.some((l) => l.starts_on <= d && d <= l.ends_on)) continue;
    const row = byDate.get(d);
    if (!row) out.push({ date: d, kind: "missing" });
    else if (row.state === "draft") out.push({ date: d, kind: "draft" });
    else if (row.state === "returned") out.push({ date: d, kind: "returned" });
    else if (row.state === "submitted") out.push({ date: d, kind: "waiting" });
  }
  return out;
}

const detail = { missing: "No timesheet", draft: "Saved as a draft, not submitted", returned: "Sent back by your manager: needs a fix", waiting: "Submitted, not yet approved" };
const tone = { missing: "bad", draft: "warn", returned: "warn", waiting: "info" } as const;
const sub = (t: string) => `<p style="margin:22px 0 0;font-size:13px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#6d6670">${esc(t)}</p>`;

export function monthEndEmail(args: { name: string | null; today: string; days: OpenDay[]; manager: string | null }) {
  const { today, days, manager } = args;
  const month = new Date(`${today}T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", timeZone: "UTC" });
  const mine = days.filter((d) => d.kind !== "waiting");
  const waiting = days.filter((d) => d.kind === "waiting");
  const first = (args.name ?? "").split(" ")[0];
  const list = (items: OpenDay[]) => mailRows(items.map((d) => ({ title: formatDay(d.date), detail: detail[d.kind], tone: tone[d.kind] })));
  const closing = [
    mine.length ? "Please submit the days above today." : "",
    waiting.length ? `For the days already submitted, remind your manager${manager ? ` (${manager})` : ""} to approve them today, so your payroll is not held back.` : "",
  ].filter(Boolean).join(" ");
  const body = `<p style="margin:0">${first ? `Hi ${esc(first)}, today` : "Today"} is the last working day of ${esc(month)}. A few days still need attention before the month closes. Payroll runs before the 7th, and timesheets must be approved before the 1st.</p>${mine.length ? sub("For you to complete") + list(mine) : ""}${waiting.length ? sub("Waiting for your manager") + list(waiting) : ""}<p style="margin:16px 0 0">${esc(closing)}</p>${mailButton(`${siteUrl()}/entry`, "Complete my timesheet")}`;
  return {
    subject: `Complete your ${month} timesheet`,
    html: mailLayout({
      preheader: `${mine.length} to complete, ${waiting.length} waiting for your manager. Close ${month} before payroll.`,
      eyebrow: "Month-end reminder",
      title: `Complete your ${month} timesheet`,
      body,
      footer: "Sent at 12 PM on the last working day of each month, only to people with days still open or waiting.",
    }),
    text: `Today is the last working day of ${month}.\n${days.map((d) => `- ${formatDay(d.date)}: ${detail[d.kind]}`).join("\n")}\n${closing}\n${siteUrl()}/entry`,
  };
}

export async function loadMonthEnd(db: SupabaseClient, today: string) {
  const [{ data: hol }, { data: people }, { data: days }, { data: leave }] = await Promise.all([
    db.from("holidays").select("holiday_date").gte("holiday_date", monthStart(today)).lte("holiday_date", monthEnd(today)),
    db.from("profiles").select("*").eq("active", true).neq("role", "executive"),
    db.from("days").select("user_id, work_date, state, status").gte("work_date", monthStart(today)).lt("work_date", today),
    db.from("leave_requests").select("user_id, starts_on, ends_on").in("state", ["pending", "approved"]).eq("half_day", false).lte("starts_on", today).gte("ends_on", monthStart(today)),
  ]);
  return {
    holidays: new Set((hol ?? []).map((h) => h.holiday_date as string)),
    people: people ?? [],
    days: days ?? [],
    leave: leave ?? [],
  };
}
