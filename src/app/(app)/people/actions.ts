"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient, getProfile, type Role } from "@/lib/supabase/server";

export type ActionState = { ok: boolean; message: string } | null;

const ROLES: Role[] = ["employee", "manager", "executive"];

async function requireAdmin() {
  const me = await getProfile();
  if (!me?.is_admin) throw new Error("Only admins can manage people.");
  return me;
}

function readFields(form: FormData) {
  const role = String(form.get("role") ?? "employee") as Role;
  const managerId = String(form.get("manager_id") ?? "");
  return {
    full_name: String(form.get("full_name") ?? "").trim(),
    role: ROLES.includes(role) ? role : "employee",
    manager_id: managerId || null,
  };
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
    await requireAdmin();
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const fields = readFields(form);
    if (!email.includes("@")) return { ok: false, message: "Enter a valid email." };
    if (!fields.full_name) return { ok: false, message: "Enter their name." };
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
      .update(fields)
      .eq("id", data.user.id);
    if (updateError) return { ok: false, message: updateError.message };
    await requirePasswordChange(admin, data.user.id);
    const promoted = await promoteManager(admin, fields.manager_id);

    revalidatePath("/people");
    return {
      ok: true,
      message: `Added ${fields.full_name}. Share ${email} and the temporary password with them. They'll choose their own password the first time they sign in.${promotedNote(promoted)}`,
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
    const isAdmin = form.get("is_admin") === "on";
    const active = form.get("active") === "on";
    // Only sent once migration 0010 has added the HR flag.
    const hr = form.get("hr_ready") ? { is_hr: form.get("is_hr") === "on" } : {};

    if (id === me.id && (!isAdmin || !active)) {
      return { ok: false, message: "You can't remove your own admin access or deactivate yourself." };
    }
    if (fields.manager_id === id) return { ok: false, message: "Someone can't report to themselves." };
    const newPassword = String(form.get("new_password") ?? "");
    if (newPassword && newPassword.length < MIN_PASSWORD) {
      return { ok: false, message: `The new password needs at least ${MIN_PASSWORD} characters.` };
    }

    // Row-level security makes sure only admins can do this update.
    const supabase = await createClient();
    const { error } = await supabase
      .from("profiles")
      .update({ ...fields, ...hr, is_admin: isAdmin, active })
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

    revalidatePath("/people");
    const saved = newPassword
      ? id === me.id
        ? "Saved, with your new password."
        : "Saved. They'll choose their own password the next time they sign in."
      : "Saved.";
    return { ok: true, message: saved + promotedNote(promoted) };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
