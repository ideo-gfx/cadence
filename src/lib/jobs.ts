import type { SupabaseClient } from "@supabase/supabase-js";
import { esc, isTestAccount, sendEach, sendEmail, sendWithCc, siteUrl } from "./email";
import { xmasEmail } from "./xmas-email";
import { newYearEmail } from "./newyear-email";
import { newWorkYearEmail } from "./newworkyear-email";
import { birthdayEmail } from "./birthday-email";
import { mailButton, mailLayout, mailRows, mailStats, mailStat } from "./email-template";
import { buildReport } from "./report";
import { reportHtml, reportSubject, reportText } from "./report-email";
import { formatDay, isWorkingDay } from "./workday";
import { notify } from "./notify";
import { isLastWorkingDayOfMonth, loadMonthEnd, monthEndEmail, openDays } from "./month-end";
import { runChecklistJob } from "./checklists";

// Scheduled jobs. Each runs at most once per date and kind (report_runs).
// Pass the service-role client: these read and stamp everyone's days.

export type JobKind =
  | "report"
  | "reminder_people"
  | "reminder_managers"
  | "digest_people"
  | "offboard"
  | "leave-auto-approve"
  | "tickets-cleanup"
  | "checklists"
  | "birthday_wishes"
  | "chat_clockin"
  | "chat_timesheet"
  | "xmas_greeting"
  | "newyear_greeting"
  | "newworkyear_greeting"
  | "month_end";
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

/** 10 PM: close today's report, then email it to leadership. */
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

/** 7 PM: nudge everyone who hasn't submitted today. Skips holidays and people on approved full-day leave. */
export async function remindPeople(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "reminder_people";
  if (!isWorkingDay(today)) return skip(kind, today, "Not a working day.");
  const { data: holiday } = await db.from("holidays").select("name").eq("holiday_date", today).maybeSingle();
  if (holiday) return skip(kind, today, `Holiday (${holiday.name}).`);
  if (!(await claim(db, today, kind))) return skip(kind, today, "Already sent.");

  const [{ data: people }, { data: days }, { data: onLeave }] = await Promise.all([
    // "*" so this still works before migration 0011 adds joining and leaving dates.
    db.from("profiles").select("*").eq("active", true).neq("role", "executive"),
    db.from("days").select("user_id, state").eq("work_date", today).in("state", ["submitted", "approved"]),
    db
      .from("leave_requests")
      .select("user_id")
      .eq("state", "approved")
      .eq("half_day", false)
      .lte("starts_on", today)
      .gte("ends_on", today),
  ]);
  const done = new Set([...(days ?? []), ...(onLeave ?? [])].map((d) => d.user_id as string));
  const employed = (p: { joined_on?: string | null; last_working_day?: string | null }) =>
    (!p.joined_on || p.joined_on <= today) && (!p.last_working_day || p.last_working_day >= today);
  const to = (people ?? []).filter((p) => !done.has(p.id) && employed(p)).map((p) => p.email as string);
  const res = await sendEmail({
    to,
    subject: `Log your day in Cadence · ${formatDay(today)}`,
    html: mailLayout({
      preheader: "It takes a minute, and your manager approves tonight.",
      eyebrow: "Timesheet reminder",
      title: "Share today's update",
      body: `<p style="margin:0">You haven't submitted your tasks for ${esc(formatDay(today))} yet. It takes a minute, and your manager approves them tonight.</p>${mailButton(`${siteUrl()}/entry`, "Log today")}`,
      footer: "This reminder is on for everyone. Ask your manager if you need it changed.",
    }),
    text: `You haven't submitted today's tasks yet. Log them here: ${siteUrl()}/entry`,
  });
  await finish(db, today, kind, res.sent, to.length);
  return { kind, date: today, status: "done", detail: `${to.length} reminder(s)${res.sent ? " sent" : " (email off)"}.` };
}

/** 9 PM: one digest per approver with timesheets, leave and regularisations waiting. Sent only when something is pending. */
export async function remindManagers(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "reminder_managers";
  if (!isWorkingDay(today)) return skip(kind, today, "Not a working day.");
  if (!(await claim(db, today, kind))) return skip(kind, today, "Already sent.");

  const [{ data: waiting }, { data: leave }, { data: regs }, { data: profiles }, { data: backups }] = await Promise.all([
    db.from("days").select("user_id").eq("state", "submitted").is("manager_approved_at", null),
    db.from("leave_requests").select("user_id").eq("state", "pending"),
    db.from("attendance_regularisations").select("user_id").eq("state", "pending"),
    db.from("profiles").select("id, email, manager_id, active"),
    db.from("approval_delegates").select("manager_id, delegate_id").lte("starts_on", today).gte("ends_on", today),
  ]);
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));
  // A manager's backup approver gets the same digest while the backup is active.
  const backupOf = new Map((backups ?? []).map((b) => [b.manager_id as string, b.delegate_id as string]));
  const counts = new Map<string, { days: number; leave: number; regs: number }>();
  const bump = (id: string, k: "days" | "leave" | "regs") => {
    const c = counts.get(id) ?? { days: 0, leave: 0, regs: 0 };
    c[k]++;
    counts.set(id, c);
  };
  const add = (rows: { user_id: string }[] | null, k: "days" | "leave" | "regs") => {
    for (const d of rows ?? []) {
      const managerId = byId.get(d.user_id)?.manager_id as string | null;
      if (!managerId) continue;
      bump(managerId, k);
      const backup = backupOf.get(managerId);
      if (backup && backup !== d.user_id) bump(backup, k);
    }
  };
  add(waiting as { user_id: string }[] | null, "days");
  add(leave as { user_id: string }[] | null, "leave");
  add(regs as { user_id: string }[] | null, "regs");

  let sent = 0;
  let emailed = false;
  for (const [managerId, c] of counts) {
    const manager = byId.get(managerId);
    if (!manager?.active) continue;
    const total = c.days + c.leave + c.regs;
    const cells = [
      c.days ? mailStat(String(c.days), c.days === 1 ? "timesheet" : "timesheets") : "",
      c.leave ? mailStat(String(c.leave), c.leave === 1 ? "leave request" : "leave requests") : "",
      c.regs ? mailStat(String(c.regs), c.regs === 1 ? "regularisation" : "regularisations") : "",
    ].filter(Boolean);
    const res = await sendEmail({
      to: [manager.email as string],
      subject: `${total} item${total === 1 ? "" : "s"} waiting for your approval`,
      html: mailLayout({
        preheader: "The daily report goes to leadership at 10 PM.",
        eyebrow: "Needs your review",
        title: `${total} item${total === 1 ? " is" : "s are"} waiting for you`,
        body: `<p style="margin:0">Approve or send back before 10 PM, when the daily report goes to leadership.</p>${mailStats(cells)}${mailButton(`${siteUrl()}/team`, "Review and approve")}`,
      }),
      text: `${total} item(s) waiting for your approval (timesheets ${c.days}, leave ${c.leave}, regularisations ${c.regs}): ${siteUrl()}/team`,
    });
    sent++;
    emailed ||= res.sent;
  }
  await finish(db, today, kind, emailed, sent);
  return { kind, date: today, status: "done", detail: `${sent} manager digest(s)${emailed ? " sent" : " (email off)"}.` };
}

const DIGEST_CATEGORIES = ["timesheet", "leave", "attendance", "profile", "documents", "expenses"];

/**
 * 9:45 AM: one email per person with the alerts they haven't opened yet.
 * Payroll alerts are never included, nothing is sent when there is nothing new,
 * and anyone can switch the digest off in Settings.
 */
export async function digestPeople(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "digest_people";
  if (!isWorkingDay(today)) return skip(kind, today, "Not a working day.");
  if (!(await claim(db, today, kind))) return skip(kind, today, "Already sent.");

  // Mondays also cover the weekend.
  const since = new Date(Date.now() - (new Date(`${today}T00:00:00Z`).getUTCDay() === 1 ? 72 : 24) * 3600 * 1000).toISOString();
  const [{ data: alerts }, { data: off }, { data: people }] = await Promise.all([
    db
      .from("notifications")
      .select("user_id, title, href, created_at")
      .in("category", DIGEST_CATEGORIES)
      .is("read_at", null)
      .gte("created_at", since)
      .order("created_at", { ascending: true }),
    db.from("notification_prefs").select("user_id").eq("category", "email_digest").eq("enabled", false),
    db.from("profiles").select("id, email, full_name").eq("active", true),
  ]);
  const optedOut = new Set((off ?? []).map((r) => r.user_id as string));
  const byUser = new Map<string, { title: string; href: string | null }[]>();
  for (const a of alerts ?? []) {
    const list = byUser.get(a.user_id as string) ?? [];
    list.push({ title: a.title as string, href: a.href as string | null });
    byUser.set(a.user_id as string, list);
  }

  let sent = 0;
  let emailed = false;
  for (const p of people ?? []) {
    const items = byUser.get(p.id as string);
    if (!items?.length || optedOut.has(p.id as string)) continue;
    const shown = items.slice(0, 10);
    const more = items.length - shown.length;
    const first = ((p.full_name as string | null) ?? "").split(" ")[0];
    const res = await sendEmail({
      to: [p.email as string],
      subject: `${items.length} update${items.length === 1 ? "" : "s"} in Cadence`,
      html: mailLayout({
        preheader: shown[0]?.title ?? "Alerts you haven't opened yet.",
        eyebrow: "Your morning digest",
        title: first ? `Good morning, ${first}` : "Good morning",
        body: `<p style="margin:0">Here is what's new since yesterday.</p>${mailRows(shown.map((i) => ({ title: i.title })))}${more > 0 ? `<p style="margin:12px 0 0;color:#6d6670">and ${more} more in your bell.</p>` : ""}${mailButton(`${siteUrl()}/`, "Open Cadence")}`,
        footer: "You can switch this digest off in Settings > Notifications.",
      }),
      text: `Since yesterday:\n${shown.map((i) => `- ${i.title}`).join("\n")}${more > 0 ? `\nand ${more} more.` : ""}\n${siteUrl()}/`,
    });
    sent++;
    emailed ||= res.sent;
  }
  await finish(db, today, kind, emailed, sent);
  return { kind, date: today, status: "done", detail: `${sent} digest(s)${emailed ? " sent" : " (email off)"}.` };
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

/** Deletes screenshots and videos 90 days after a ticket was resolved. The ticket and its thread stay. Safe to run more than once. */
export async function cleanupTicketFiles(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "tickets-cleanup";
  const cutoff = new Date(Date.now() - 90 * 86400000).toISOString();
  const { data: old, error } = await db.from("tickets").select("id").eq("status", "resolved").lt("resolved_at", cutoff);
  if (error) return skip(kind, today, /tickets/.test(error.message) ? "Run migration 0033 first." : error.message);
  const ids = (old ?? []).map((t) => t.id as string);
  if (ids.length === 0) return { kind, date: today, status: "done", detail: "Nothing to clean up." };
  const { data: files } = await db.from("ticket_files").select("id, storage_path").in("ticket_id", ids);
  const list = files ?? [];
  if (list.length) {
    await db.storage.from("tickets").remove(list.map((f) => f.storage_path as string));
    await db.from("ticket_files").delete().in("id", list.map((f) => f.id as string));
  }
  return { kind, date: today, status: "done", detail: `Removed ${list.length} attachment(s).` };
}

/** Daily 10 AM: start onboarding and offboarding checklists, tick auto tasks, remind owners, escalate overdue ones. */
export async function runChecklists(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "checklists";
  if (!(await claim(db, today, kind))) return skip(kind, today, "Already ran today.");
  const r = await runChecklistJob(db, today);
  await finish(db, today, kind, false, 0);
  return { kind, date: today, status: "done", detail: r.detail };
}

const dayBefore = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
const isLeapYear = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/**
 * 9 AM IST on working days: one birthday wish to each person whose birthday it is, with the rest of the team in Cc.
 * Birthdays that fell on a weekend or holiday since the last working day go out now. 29 Feb counts as 28 Feb in non-leap years.
 * People who hide their birthday, or have none saved, are skipped. Runs once per date (report_runs).
 */
export async function birthdayWishes(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "birthday_wishes";
  const { data: hol } = await db.from("holidays").select("holiday_date").gte("holiday_date", dayBefore(dayBefore(dayBefore(dayBefore(today)))));
  const holidays = new Set((hol ?? []).map((h) => h.holiday_date as string));
  if (!isWorkingDay(today) || holidays.has(today)) return skip(kind, today, "Not a working day.");
  if (!(await claim(db, today, kind))) return skip(kind, today, "Already sent.");

  // Today plus the days off just before it.
  const days = [today];
  for (let d = dayBefore(today); !isWorkingDay(d) || holidays.has(d); d = dayBefore(d)) days.push(d);
  const wanted = new Set(
    days.flatMap((d) => {
      const md = d.slice(5);
      return md === "02-28" && !isLeapYear(Number(d.slice(0, 4))) ? ["02-28", "02-29"] : [md];
    }),
  );

  const { data: people } = await db.from("profiles").select("id, email, full_name, birthday, hide_birthday").eq("active", true);
  const all = (people ?? []).filter((p) => p.email && !isTestAccount(p.email as string));
  const cc = all.map((p) => p.email as string);
  const birthdays = all.filter((p) => p.birthday && !p.hide_birthday && wanted.has((p.birthday as string).slice(5)));
  let sent = 0;
  for (const p of birthdays) {
    const mail = birthdayEmail(p.full_name as string | null);
    const res = await sendWithCc({ to: p.email as string, cc, ...mail });
    if (res.sent) sent++;
    else if (res.error) console.error(`[birthday] ${p.email}: ${res.error}`);
  }
  await finish(db, today, kind, sent > 0, sent);
  return { kind, date: today, status: "done", detail: `${birthdays.length} birthday(s)${sent ? `, ${sent} wish(es) sent` : " (email off)"}.` };
}

/** 12 PM IST on 24 Dec 2026: the Christmas greeting to every active person. Runs once (report_runs), GA only. */
export async function xmasGreeting(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "xmas_greeting";
  if (today !== "2026-12-24") return skip(kind, today, "Only sends on 24 Dec 2026.");
  if (!(await claim(db, today, kind))) return skip(kind, today, "Already sent.");
  const { data: people } = await db.from("profiles").select("email, full_name").eq("active", true);
  const to = (people ?? []).filter((p) => p.email && !isTestAccount(p.email as string));
  const res = await sendEach(to.map((p) => ({ to: p.email as string, ...xmasEmail(p.full_name as string | null) })));
  if (res.error) console.error(`[xmas] stopped after ${res.sent.length}: ${res.error}`);
  await finish(db, today, kind, res.sent.length > 0, res.sent.length);
  return { kind, date: today, status: "done", detail: res.sent.length ? `Sent ${res.sent.length} of ${to.length} greeting(s)${res.error ? `; stopped: ${res.error}` : ""}.` : `Not sent (${res.error ?? "email is off"}).` };
}

/** 6 PM IST on 31 Dec 2026: the New Year greeting to every active person (one mail each, no Cc). Runs once (report_runs), GA only. */
export async function newYearGreeting(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "newyear_greeting";
  if (today !== "2026-12-31") return skip(kind, today, "Only sends on 31 Dec 2026.");
  if (!(await claim(db, today, kind))) return skip(kind, today, "Already sent.");
  const { data: people } = await db.from("profiles").select("email, full_name").eq("active", true);
  const to = (people ?? []).filter((p) => p.email && !isTestAccount(p.email as string));
  const res = await sendEach(to.map((p) => ({ to: p.email as string, ...newYearEmail(p.full_name as string | null) })));
  if (res.error) console.error(`[newyear] stopped after ${res.sent.length}: ${res.error}`);
  await finish(db, today, kind, res.sent.length > 0, res.sent.length);
  return { kind, date: today, status: "done", detail: res.sent.length ? `Sent ${res.sent.length} of ${to.length} greeting(s)${res.error ? `; stopped: ${res.error}` : ""}.` : `Not sent (${res.error ?? "email is off"}).` };
}

/** 9:55 AM IST on Mon 4 Jan 2027: the new work year greeting to every active person (one mail each, no Cc). Runs once (report_runs), GA only. */
export async function newWorkYearGreeting(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "newworkyear_greeting";
  if (today !== "2027-01-04") return skip(kind, today, "Only sends on 4 Jan 2027.");
  if (!(await claim(db, today, kind))) return skip(kind, today, "Already sent.");
  const { data: people } = await db.from("profiles").select("email, full_name").eq("active", true);
  const to = (people ?? []).filter((p) => p.email && !isTestAccount(p.email as string));
  const res = await sendEach(to.map((p) => ({ to: p.email as string, ...newWorkYearEmail(p.full_name as string | null) })));
  if (res.error) console.error(`[newworkyear] stopped after ${res.sent.length}: ${res.error}`);
  await finish(db, today, kind, res.sent.length > 0, res.sent.length);
  return { kind, date: today, status: "done", detail: res.sent.length ? `Sent ${res.sent.length} of ${to.length} greeting(s)${res.error ? `; stopped: ${res.error}` : ""}.` : `Not sent (${res.error ?? "email is off"}).` };
}

/**
 * 12 PM IST on the last working day of the month: one mail to each person with open days
 * (no timesheet, draft, sent back) or days waiting for their manager. Skips everyone else.
 */
export async function monthEndReminder(db: SupabaseClient, today: string): Promise<JobResult> {
  const kind = "month_end";
  const data = await loadMonthEnd(db, today);
  if (!isLastWorkingDayOfMonth(today, data.holidays)) return skip(kind, today, "Not the last working day of the month.");
  if (!(await claim(db, today, kind))) return skip(kind, today, "Already sent.");

  const nameOf = new Map(data.people.map((p) => [p.id as string, (p.full_name as string | null) || (p.email as string)]));
  const items: { to: string; subject: string; html: string; text: string }[] = [];
  for (const p of data.people) {
    if (!p.email || isTestAccount(p.email as string)) continue;
    const days = openDays({
      today,
      holidays: data.holidays,
      joinedOn: p.joined_on as string | null | undefined,
      lastWorkingDay: p.last_working_day as string | null | undefined,
      days: data.days.filter((d) => d.user_id === p.id) as { work_date: string; state: string; status: string }[],
      leave: data.leave.filter((l) => l.user_id === p.id) as { starts_on: string; ends_on: string }[],
    });
    if (days.length === 0) continue;
    const manager = p.manager_id ? nameOf.get(p.manager_id as string) ?? null : null;
    items.push({ to: p.email as string, ...monthEndEmail({ name: p.full_name as string | null, today, days, manager }) });
  }
  const res = await sendEach(items);
  if (res.error) console.error(`[month-end] stopped after ${res.sent.length}: ${res.error}`);
  await finish(db, today, kind, res.sent.length > 0, res.sent.length);
  return { kind, date: today, status: "done", detail: items.length ? `${res.sent.length} of ${items.length} reminder(s) sent${res.error ? `; stopped: ${res.error}` : ""}${res.sent.length ? "" : " (email off)"}.` : "Everyone is up to date." };
}
