import type { SupabaseClient } from "@supabase/supabase-js";
import { esc, sendEmail, siteUrl } from "./email";
import { buildReport } from "./report";
import { reportHtml, reportSubject, reportText } from "./report-email";
import { formatDay, isWorkingDay } from "./workday";
import { notify } from "./notify";

// Scheduled jobs. Each runs at most once per date and kind (report_runs).
// Pass the service-role client: these read and stamp everyone's days.

export type JobKind = "report" | "reminder_people" | "reminder_managers" | "offboard" | "leave-auto-approve" | "chat_clockin" | "chat_timesheet";
export type JobResult = { kind: JobKind; date: string; status: "done" | "skipped"; detail: string };

/** Claims today's run, or returns false if it already ran. */
async function claim(db: SupabaseClient, date: string, kind: JobKind) {
  const { error } = await db.from("report_runs").insert({ run_date: date, kind });
  if (!error) return true;
  if (error.code === "23505") return false; // already ran
  throw new Error(error.message);
}

async function finish(db: SupabaseClient, date: string, kind: JobKind, emailed: boolean, recipients: number) {
  await db.from("report_runs").update({ emailed, recipients }).eq("run_date", date).eq("kind", kind);
}

const skip = (kind: JobKind, date: string, detail: string): JobResult => ({ kind, date, status: "skipped", detail });

/** 9 PM: close today's report, then email it to leadership. */
export async function runDailyReport(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "report";
  if (!isWorkingDay(today)) return skip(kind, today, "Not a working day; approvals roll into the next report.");
  if (!(await claim(db, today, kind))) return skip(kind, today, "Already sent.");

  // Stamp every approved day not yet reported, including late ones from earlier dates.
  const { error } = await db
    .from("days")
    .update({ reported_on: today })
    .eq("state", "approved")
    .is("reported_on", null)
    .lte("work_date", today);
  if (error) throw new Error(error.message);

  const report = await buildReport(db, today, { today });
  const { data: leaders } = await db.from("profiles").select("email").eq("role", "executive").eq("active", true);
  const to = (leaders ?? []).map((l) => l.email as string);
  const res = await sendEmail({ to, subject: reportSubject(report), html: reportHtml(report), text: reportText(report) });
  await finish(db, today, kind, res.sent, to.length);
  return {
    kind,
    date: today,
    status: "done",
    detail: res.sent ? `Emailed ${to.length} leader(s).` : `Report closed; email not sent (${res.error ?? "email is off"}).`,
  };
}

const button = (href: string, label: string) =>
  `<a href="${href}" style="display:inline-block;background:#b92d63;color:#fff;text-decoration:none;border-radius:8px;padding:10px 16px;font-family:Arial,sans-serif;font-size:14px">${esc(label)}</a>`;

const shell = (body: string) =>
  `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:24px 16px;background:#f7f7f5"><div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e5e5e0;border-radius:12px;padding:24px;font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#171717">${body}</div></body></html>`;

/** 6:30 PM: nudge everyone who hasn't submitted today. */
export async function remindPeople(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "reminder_people";
  if (!isWorkingDay(today)) return skip(kind, today, "Not a working day.");
  if (!(await claim(db, today, kind))) return skip(kind, today, "Already sent.");

  const [{ data: people }, { data: days }] = await Promise.all([
    // "*" so this still works before migration 0011 adds joining and leaving dates.
    db.from("profiles").select("*").eq("active", true).neq("role", "executive"),
    db.from("days").select("user_id, state").eq("work_date", today).in("state", ["submitted", "approved"]),
  ]);
  const done = new Set((days ?? []).map((d) => d.user_id as string));
  const employed = (p: { joined_on?: string | null; last_working_day?: string | null }) =>
    (!p.joined_on || p.joined_on <= today) && (!p.last_working_day || p.last_working_day >= today);
  const to = (people ?? []).filter((p) => !done.has(p.id) && employed(p)).map((p) => p.email as string);
  const res = await sendEmail({
    to,
    subject: `Log your day in Cadence · ${formatDay(today)}`,
    html: shell(
      `<p style="margin:0 0 16px">You haven't submitted today's tasks yet. It takes a minute, and your manager approves them tonight.</p>${button(`${siteUrl()}/entry`, "Log today")}`,
    ),
    text: `You haven't submitted today's tasks yet. Log them here: ${siteUrl()}/entry`,
  });
  await finish(db, today, kind, res.sent, to.length);
  return { kind, date: today, status: "done", detail: `${to.length} reminder(s)${res.sent ? " sent" : " (email off)"}.` };
}

/** 8 PM: nudge managers who have days waiting for approval. */
export async function remindManagers(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "reminder_managers";
  if (!isWorkingDay(today)) return skip(kind, today, "Not a working day.");
  if (!(await claim(db, today, kind))) return skip(kind, today, "Already sent.");

  const [{ data: waiting }, { data: profiles }, { data: backups }] = await Promise.all([
    db.from("days").select("user_id").eq("state", "submitted").is("manager_approved_at", null),
    db.from("profiles").select("id, email, manager_id, active"),
    db.from("approval_delegates").select("manager_id, delegate_id").lte("starts_on", today).gte("ends_on", today),
  ]);
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));
  // A manager's backup approver gets the same nudge while the backup is active.
  const backupOf = new Map((backups ?? []).map((b) => [b.manager_id as string, b.delegate_id as string]));
  const countByManager = new Map<string, number>();
  const bump = (id: string) => countByManager.set(id, (countByManager.get(id) ?? 0) + 1);
  for (const d of waiting ?? []) {
    const managerId = byId.get(d.user_id)?.manager_id as string | null;
    if (!managerId) continue;
    bump(managerId);
    const backup = backupOf.get(managerId);
    if (backup && backup !== d.user_id) bump(backup);
  }

  let sent = 0;
  let emailed = false;
  for (const [managerId, n] of countByManager) {
    const manager = byId.get(managerId);
    if (!manager?.active) continue;
    const res = await sendEmail({
      to: [manager.email as string],
      subject: `${n} day${n === 1 ? "" : "s"} waiting for your approval`,
      html: shell(
        `<p style="margin:0 0 16px">${n} day${n === 1 ? " is" : "s are"} waiting for your approval. The daily report goes to leadership at 9 PM.</p>${button(`${siteUrl()}/team`, "Review and approve")}`,
      ),
      text: `${n} day(s) waiting for your approval: ${siteUrl()}/team`,
    });
    sent++;
    emailed ||= res.sent;
  }
  await finish(db, today, kind, emailed, sent);
  return { kind, date: today, status: "done", detail: `${sent} manager reminder(s)${emailed ? " sent" : " (email off)"}.` };
}

/**
 * Just after midnight: switch off people whose last working day has passed, so
 * they can't sign in. Their history stays. Safe to run more than once.
 */
export async function offboardLeavers(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "offboard";
  const { data, error } = await db
    .from("profiles")
    .select("id, email, last_working_day")
    .eq("active", true)
    .lt("last_working_day", today);
  if (error) {
    // Migration 0011 adds last_working_day; until it runs there's nobody to switch off.
    if (/last_working_day/.test(error.message)) return skip(kind, today, "Run migration 0011 first.");
    throw new Error(error.message);
  }
  const leavers = data ?? [];
  for (const p of leavers) {
    const { error: banError } = await db.auth.admin.updateUserById(p.id as string, { ban_duration: "876000h" });
    if (banError) throw new Error(`Could not block sign-in for ${p.email}: ${banError.message}`);
    const { error: updateError } = await db.from("profiles").update({ active: false }).eq("id", p.id);
    if (updateError) throw new Error(updateError.message);
    await db.from("hr_audit").insert({
      actor_id: null,
      person_id: p.id,
      action: "person_deactivated",
      detail: { last_working_day: p.last_working_day, by: "nightly job" },
    });
  }
  return {
    kind,
    date: today,
    status: leavers.length ? "done" : "skipped",
    detail: leavers.length ? `Switched off ${leavers.length} leaver(s).` : "Nobody to switch off.",
  };
}

/**
 * Nightly: leave the manager approved but HR hasn't answered in 3 days is approved
 * automatically (migration 0012 does the work). Days need only the manager. Safe to run more than once.
 */
export async function autoApproveLeave(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "leave-auto-approve";
  const { data, error } = await db.rpc("auto_approve_leave", { p_days: 3 });
  if (error) {
    if (/auto_approve_leave/.test(error.message)) return skip(kind, today, "Run migration 0012 first.");
    throw new Error(error.message);
  }
  const n = Number(data ?? 0);
  return {
    kind,
    date: today,
    status: n ? "done" : "skipped",
    detail: n ? `Auto-approved ${n} leave request(s).` : "Nothing to auto-approve.",
  };
}

/** Active, employed, non-leadership people with no approved full-day leave or company holiday today. */
async function expectedToday(db: SupabaseClient, today: string): Promise<string[]> {
  const [{ data: people }, { data: holiday }, { data: leave }, { data: offDays }] = await Promise.all([
    db.from("profiles").select("*").eq("active", true).neq("role", "executive"),
    db.from("holidays").select("holiday_date").eq("holiday_date", today).limit(1),
    db.from("leave_requests").select("user_id, half_day").eq("state", "approved").lte("starts_on", today).gte("ends_on", today),
    db.from("days").select("user_id").eq("work_date", today).in("status", ["full_day_leave", "holiday"]),
  ]);
  if ((holiday ?? []).length > 0) return [];
  const off = new Set([
    ...(leave ?? []).filter((l) => !l.half_day).map((l) => l.user_id as string),
    ...(offDays ?? []).map((d) => d.user_id as string),
  ]);
  const employed = (p: { joined_on?: string | null; last_working_day?: string | null }) =>
    (!p.joined_on || p.joined_on <= today) && (!p.last_working_day || p.last_working_day >= today);
  return (people ?? []).filter((p) => !off.has(p.id) && employed(p)).map((p) => p.id as string);
}

/** 10:15 AM: remind people who haven't clocked in. In-app bell plus Google Chat. */
export async function remindClockIn(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "chat_clockin";
  if (!isWorkingDay(today)) return skip(kind, today, "Not a working day.");
  if (!(await claim(db, today, kind))) return skip(kind, today, "Already sent.");
  const ids = await expectedToday(db, today);
  const { data: punched } = await db.from("attendance_punches").select("user_id").eq("work_date", today).not("check_in_at", "is", null);
  const done = new Set((punched ?? []).map((p) => p.user_id as string));
  const to = ids.filter((i) => !done.has(i));
  await notify(to, { category: "reminder", title: "Clock in for today", body: "You haven't checked in yet. It takes a few seconds.", href: "/checkin" });
  await finish(db, today, kind, false, to.length);
  return { kind, date: today, status: "done", detail: `${to.length} clock-in reminder(s).` };
}

/** 7 PM: remind people whose timesheet isn't submitted. In-app bell plus Google Chat. */
export async function remindTimesheetChat(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "chat_timesheet";
  if (!isWorkingDay(today)) return skip(kind, today, "Not a working day.");
  if (!(await claim(db, today, kind))) return skip(kind, today, "Already sent.");
  const ids = await expectedToday(db, today);
  const { data: days } = await db.from("days").select("user_id").eq("work_date", today).in("state", ["submitted", "approved"]);
  const done = new Set((days ?? []).map((d) => d.user_id as string));
  const to = ids.filter((i) => !done.has(i));
  await notify(to, { category: "reminder", title: "Submit today's timesheet", body: "Log your tasks so your manager can approve them tonight.", href: "/entry" });
  await finish(db, today, kind, false, to.length);
  return { kind, date: today, status: "done", detail: `${to.length} timesheet reminder(s).` };
}
