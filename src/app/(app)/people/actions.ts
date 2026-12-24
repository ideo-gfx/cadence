"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient, getProfile, type Profile } from "@/lib/supabase/server";
import { ACCESS_ROLES, canEditPerson, storeAccess, type AccessRole, type BaseRole } from "@/lib/people";
import { teamToday } from "@/lib/workday";
import { emailConfigured, isTestAccount, sendEach } from "@/lib/email";
import { welcomeEmail } from "@/lib/welcome-email";
import { ensureChecklists } from "@/lib/checklists";
import { xmasGreeting } from "@/lib/jobs";

export type ActionState = { ok: boolean; message: string } | null;

async function requireAdmin() {
  const me = await getProfile();
  if (!me?.is_admin) throw new Error("Only admins can manage people.");
  return me;
}

/** HR adds people and keeps their details; roles and reporting lines stay with admins. */
async function requireAdminOrHr() {
  const me = await getProfile();
  if (!me?.is_admin && !me?.is_hr) throw new Error("Only HR or an admin can do this.");
  return me;
}


/** Starts onboarding or offboarding checklists for this person. Never fails the save. */
async function startChecklists(userId: string, by: string | null) {
  try {
    await ensureChecklists(createAdminClient(), userId, by, teamToday());
  } catch (e) {
    console.error("[checklists] could not start:", e);
  }
}

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

function readDetails(form: FormData) {
  const joined = String(form.get("joined_on") ?? "").trim();
  const last = String(form.get("last_working_day") ?? "").trim();
  return {
    employee_code: String(form.get("employee_code") ?? "").trim(),
    designation: String(form.get("designation") ?? "").trim(),
    joined_on: isDate(joined) ? joined : null,
    last_working_day: isDate(last) ? last : null,
  };
}

/** "none" (or empty) means no reporting manager. */
const NO_MANAGER = "none";

function readFields(form: FormData) {
  const managerId = String(form.get("manager_id") ?? "");
  return {
    full_name: String(form.get("full_name") ?? "").trim(),
    manager_id: managerId && managerId !== NO_MANAGER ? managerId : null,
  };
}

/** The role type picked in the form: Employee, Manager, Leadership, Admin or HR. */
function readAccess(form: FormData): AccessRole {
  const a = String(form.get("access") ?? "employee") as AccessRole;
  return ACCESS_ROLES.includes(a) ? a : "employee";
}

const MIN_PASSWORD = 8;

/**
 * Makes someone choose their own password at their next sign-in. Ignores the
 * error if migration 0009 hasn't been run yet, so adding people still works.
 */
async function requirePasswordChange(admin: ReturnType<typeof createAdminClient>, id: string) {
  const { error } = await admin.from("profiles").update({ must_change_password: true }).eq("id", id);
  if (error) console.error("Could not flag a temporary password (run migration 0009):", error.message);
}

/**
 * The person someone reports to needs the Manager role to approve their days,
 * so an employee picked as a manager is promoted. Returns their name if so.
 */
async function promoteManager(admin: ReturnType<typeof createAdminClient>, managerId: string | null) {
  if (!managerId) return null;
  const { data } = await admin
    .from("profiles")
    .update({ role: "manager" })
    .eq("id", managerId)
    .eq("role", "employee")
    .select("full_name, email");
  const m = data?.[0];
  return m ? m.full_name || m.email : null;
}

const promotedNote = (name: string | null) => (name ? ` ${name} is now a manager so they can approve.` : "");

/** Adds a person with a starting password the admin shares with them. */
export async function addPerson(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    // Only admins add people.
    await requireAdmin();
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const fields = readFields(form);
    const access = storeAccess(readAccess(form));
    if (!email.includes("@")) return { ok: false, message: "Enter a valid email." };
    if (!fields.full_name) return { ok: false, message: "Enter their name." };
    if (!String(form.get("manager_id") ?? "")) {
      return { ok: false, message: "Choose who they report to, or pick “No reporting manager”." };
    }
    const details = readDetails(form);
    if (!details.joined_on) return { ok: false, message: "Enter their joining date." };
    const password = String(form.get("password") ?? "");
    if (password.length < MIN_PASSWORD) {
      return { ok: false, message: `The password needs at least ${MIN_PASSWORD} characters.` };
    }

    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      password,
      user_metadata: { full_name: fields.full_name },
    });
    if (error || !data.user) {
      const taken = error?.message.toLowerCase().includes("already");
      return { ok: false, message: taken ? `${email} is already added.` : (error?.message ?? "Could not add them.") };
    }

    // The sign-up trigger created the profile; now set role and manager.
    const { error: updateError } = await admin
      .from("profiles")
      .update({ ...fields, role: access.role, ...(form.get("hr_ready") ? { is_hr: access.is_hr } : {}), ...(form.get("ranks_ready") ? { is_intern: access.is_intern } : {}), is_admin: access.is_admin })
      .eq("id", data.user.id);
    if (updateError) return { ok: false, message: updateError.message };
    await requirePasswordChange(admin, data.user.id);
    // HR details come from migration 0011; skip them quietly before it runs.
    {
      const { error: detailError } = await admin
        .from("profiles")
        .update({ employee_code: details.employee_code, designation: details.designation, joined_on: details.joined_on })
        .eq("id", data.user.id);
      if (detailError) console.error("Could not save HR details (run migration 0011):", detailError.message);
    }
    const promoted = await promoteManager(admin, fields.manager_id);

    // The admin chose in the pop-up whether to send the welcome email now.
    let welcomeNote = "";
    if (form.get("send_welcome") === "1") {
      if (!emailConfigured()) welcomeNote = " Welcome email not sent: email is off here (it only sends on GA).";
      else if (isTestAccount(email)) welcomeNote = " Welcome email skipped for a test account.";
      else {
        const r = await sendWelcomeTo(admin, [{ id: data.user.id, email, full_name: fields.full_name }]);
        welcomeNote = r.sent ? " Welcome email sent." : ` Welcome email failed${r.error ? `: ${r.error}` : ""}. You can send it from the People page.`;
      }
    }

    await startChecklists(data.user.id, null);
    revalidatePath("/onboarding");
    revalidatePath("/people");
    return {
      ok: true,
      message: `Added ${fields.full_name}.${welcomeNote} Share ${email} and the temporary password with them. They'll choose their own password the first time they sign in.${promotedNote(promoted)}`,
    };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** Updates name, role, manager, admin and HR flags, and active status. */
export async function updatePerson(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const me = await requireAdmin();
    const id = String(form.get("id") ?? "");
    const fields = readFields(form);
    const access = readAccess(form);
    // Status replaces the old Active tick: Active, Resigned (serving notice, needs a last
    // working day) or Left (switched off, can't sign in).
    const status = String(form.get("status") ?? "active");
    const active = status !== "left";
    const lwdAsked = readDetails(form).last_working_day;
    if (status === "resigned" && !lwdAsked) {
      return { ok: false, message: "Enter the last working day for someone who has resigned." };
    }
    const lastDay = status === "active" ? null : (lwdAsked ?? teamToday());
    if (id === me.id && (access !== "admin" || status !== "active")) {
      return { ok: false, message: "You can't remove your own admin access or mark yourself as resigned or left." };
    }
    if (fields.manager_id === id) return { ok: false, message: "Someone can't report to themselves." };
    const newPassword = String(form.get("new_password") ?? "");
    if (newPassword && newPassword.length < MIN_PASSWORD) {
      return { ok: false, message: `The new password needs at least ${MIN_PASSWORD} characters.` };
    }

    // Row-level security makes sure only admins can do this update.
    const supabase = await createClient();
    const { data: cur } = await supabase.from("profiles").select("role").eq("id", id).single();
    const stored = storeAccess(access, (cur?.role ?? "employee") as BaseRole);
    const { error } = await supabase
      .from("profiles")
      .update({
        ...fields,
        role: stored.role,
        is_admin: stored.is_admin,
        // Only sent once migration 0010 has added the HR flag.
        ...(form.get("hr_ready") ? { is_hr: stored.is_hr } : {}),
        ...(form.get("ranks_ready") ? { is_intern: stored.is_intern } : {}),
        active,
      })
      .eq("id", id);
    if (error) return { ok: false, message: error.message };

    // Block or allow sign-in to match the active flag.
    const admin = createAdminClient();
    const { error: banError } = await admin.auth.admin.updateUserById(id, {
      ban_duration: active ? "none" : "876000h",
      ...(newPassword ? { password: newPassword } : {}),
    });
    if (banError) return { ok: false, message: banError.message };
    if (newPassword && id !== me.id) await requirePasswordChange(admin, id);
    const promoted = await promoteManager(admin, fields.manager_id);

    // HR details share this Save (admin view). Only call HR's function when something
    // changed, so unchanged saves don't fill the HR audit trail.
    let hrNote = "";
    if (form.get("details_ready")) {
      const d = { ...readDetails(form), last_working_day: lastDay };
      const { data: before } = await supabase
        .from("profiles")
        .select("employee_code, designation, joined_on, last_working_day")
        .eq("id", id)
        .maybeSingle();
      const changed =
        (before?.employee_code ?? "") !== d.employee_code ||
        (before?.designation ?? "") !== d.designation ||
        (before?.joined_on ?? null) !== d.joined_on ||
        (before?.last_working_day ?? null) !== d.last_working_day;
      if (changed) {
        const { data: cancelled, error: hrError } = await supabase.rpc("hr_update_person", {
          p_id: id,
          p_code: d.employee_code,
          p_designation: d.designation,
          p_joined: d.joined_on,
          p_last_day: d.last_working_day,
        });
        if (hrError) return { ok: false, message: `Saved, but the HR details were not: ${hrError.message}` };
        if (d.last_working_day && Number(cancelled ?? 0) > 0) {
          hrNote = ` ${Number(cancelled)} leave request(s) after their last working day were cancelled.`;
        }
        revalidatePath("/attendance");
        revalidatePath("/leave");
      }
    }

    await startChecklists(id, me.id);
    revalidatePath("/onboarding");
    revalidatePath("/people");
    const saved = newPassword
      ? id === me.id
        ? "Saved, with your new password."
        : "Saved. They'll choose their own password the next time they sign in."
      : "Saved.";
    return { ok: true, message: saved + promotedNote(promoted) + hrNote };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** HR details: employee ID, designation, joining date and last working day. */
export async function updateHrDetails(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const me = await requireAdminOrHr();
    const id = String(form.get("id") ?? "");
    const d = readDetails(form);
    // The database checks this too; this gives a clear message first.
    {
      const sb = await createClient();
      const { data: target } = await sb.from("profiles").select("*").eq("id", id).maybeSingle();
      if (target && !canEditPerson(me, target as Profile)) {
        return { ok: false, message: "You can only edit people below your own role. Ask an admin." };
      }
    }
    // HR can mark someone as resigned (with a last working day); Cadence switches them
    // off the night after it. Marking someone as left right away is for admins.
    const status = String(form.get("status") ?? "active");
    if (status === "resigned" && !d.last_working_day) {
      return { ok: false, message: "Enter the last working day for someone who has resigned." };
    }
    if (status === "active") d.last_working_day = null;
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("hr_update_person", {
      p_id: id,
      p_code: d.employee_code,
      p_designation: d.designation,
      p_joined: d.joined_on,
      p_last_day: d.last_working_day,
    });
    if (error) {
      const missing = /hr_update_person|schema cache|does not exist/i.test(error.message);
      return { ok: false, message: missing ? "Run supabase/migrations/0011_hr_lifecycle.sql first." : error.message };
    }
    await startChecklists(id, me.id);
    revalidatePath("/onboarding");
    revalidatePath("/people");
    revalidatePath("/attendance");
    revalidatePath("/leave");
    const cancelled = Number(data ?? 0);
    return {
      ok: true,
      message: d.last_working_day
        ? `Saved. They can sign in until the end of their last working day.${cancelled ? ` ${cancelled} leave request(s) after it were cancelled.` : ""}`
        : "Saved.",
    };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** Per click cap, so one send never eats the whole 100-a-day Resend allowance. */
const WELCOME_LIMIT = 60;

/** Sends the welcome email to these people and records who got it. Returns the count sent (or an error). */
async function sendWelcomeTo(
  db: ReturnType<typeof createAdminClient>,
  people: { id: string; email: string; full_name: string | null }[],
): Promise<{ sent: number; error?: string }> {
  const res = await sendEach(people.map((p) => ({ to: p.email, ...welcomeEmail(p.full_name) })));
  const got = new Set(res.sent);
  const rows = people.filter((p) => got.has(p.email)).map((p) => ({ user_id: p.id }));
  if (rows.length) await db.from("welcome_emails").upsert(rows, { onConflict: "user_id" });
  return { sent: rows.length, error: res.error };
}

/** Sends the welcome email once to every active person who hasn't had it. Admins only. */
export async function sendWelcomeEmails(): Promise<ActionState> {
  await requireAdmin();
  if (!emailConfigured()) return { ok: false, message: "Email is off here. The welcome email only sends on GA." };
  const db = createAdminClient();
  const [{ data: people }, { data: done, error }] = await Promise.all([
    db.from("profiles").select("id, email, full_name").eq("active", true),
    db.from("welcome_emails").select("user_id"),
  ]);
  if (error) return { ok: false, message: "Run migration 0032_welcome_emails.sql first." };
  const had = new Set((done ?? []).map((d) => d.user_id as string));
  const todo = (people ?? []).filter((p) => p.email && !had.has(p.id as string) && !isTestAccount(p.email as string));
  if (todo.length === 0) return { ok: true, message: "Everyone has already received the welcome email." };
  const batch = todo.slice(0, WELCOME_LIMIT);
  const res = await sendWelcomeTo(db, batch.map((p) => ({ id: p.id as string, email: p.email as string, full_name: p.full_name as string | null })));
  if (res.error) return { ok: false, message: `Sent ${res.sent}, then Resend stopped: ${res.error}` };
  const left = todo.length - res.sent;
  return { ok: true, message: `Sent to ${res.sent} ${res.sent === 1 ? "person" : "people"}.${left ? ` ${left} left: click again tomorrow.` : ""}` };
}

/** Sends the 24 Dec 2026 Christmas greeting by hand (HR or admin). Same once-only stamp as the cron. */
export async function sendXmasGreeting(): Promise<ActionState> {
  await requireAdminOrHr();
  if (!emailConfigured()) return { ok: false, message: "Email is off here. It only sends on GA." };
  const r = await xmasGreeting(createAdminClient(), teamToday());
  return { ok: r.status === "done", message: r.detail };
}
