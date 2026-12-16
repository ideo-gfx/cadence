"use server";

import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient, getProfile, homeFor } from "@/lib/supabase/server";
import {
  LOCK_MINUTES,
  MAX_TRIES,
  RESET_MINUTES,
  checkSecret,
  hashSecret,
  isValidPin,
  newResetCode,
  setUnlocked,
} from "@/lib/cpin";
import { esc, sendEmail } from "@/lib/email";

export type State = { error: string } | null;
export type ResetState = { error?: string; sent?: boolean } | null;

const PIN_RULE = "Your CPIN must be exactly 4 digits.";

/** First time on this account: choose a CPIN. */
export async function createCpin(_prev: State, form: FormData): Promise<State> {
  const me = await getProfile();
  if (!me) return { error: "Your session ended. Sign in again." };
  const pin = String(form.get("pin") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  if (!isValidPin(pin)) return { error: PIN_RULE };
  if (pin !== confirm) return { error: "The two CPINs don't match." };

  const admin = createAdminClient();
  const { data: existing } = await admin.from("cpins").select("user_id").eq("user_id", me.id).maybeSingle();
  // Changing an existing CPIN goes through "Forgot CPIN", which checks your password and email.
  if (existing) redirect("/cpin");
  const { error } = await admin.from("cpins").insert({ user_id: me.id, pin_hash: hashSecret(pin) });
  if (error) return { error: error.message };
  await setUnlocked(me.id);
  redirect(homeFor[me.role]);
}

/** Opening the app: enter the CPIN. */
export async function unlockCpin(_prev: State, form: FormData): Promise<State> {
  const me = await getProfile();
  if (!me) return { error: "Your session ended. Sign in again." };
  const pin = String(form.get("pin") ?? "");
  if (!isValidPin(pin)) return { error: PIN_RULE };

  const admin = createAdminClient();
  const { data: row } = await admin.from("cpins").select("*").eq("user_id", me.id).maybeSingle();
  if (!row) redirect("/cpin");

  if (row.locked_until && new Date(row.locked_until) > new Date()) {
    const mins = Math.ceil((new Date(row.locked_until).getTime() - Date.now()) / 60000);
    return { error: `Too many wrong tries. Try again in ${mins} min, or use Forgot CPIN.` };
  }
  if (!checkSecret(pin, row.pin_hash)) {
    const failed = (row.failed_attempts ?? 0) + 1;
    if (failed >= MAX_TRIES) {
      await admin
        .from("cpins")
        .update({ failed_attempts: 0, locked_until: new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() })
        .eq("user_id", me.id);
      return { error: `Too many wrong tries. Locked for ${LOCK_MINUTES} min, or use Forgot CPIN.` };
    }
    await admin.from("cpins").update({ failed_attempts: failed }).eq("user_id", me.id);
    const left = MAX_TRIES - failed;
    return { error: `That's not your CPIN. ${left} ${left === 1 ? "try" : "tries"} left.` };
  }
  await admin.from("cpins").update({ failed_attempts: 0, locked_until: null }).eq("user_id", me.id);
  await setUnlocked(me.id);
  redirect(homeFor[me.role]);
}

/** Forgot CPIN, step 1: prove it's you with the sign-in password, then email a 6-digit code. */
export async function requestReset(_prev: ResetState, form: FormData): Promise<ResetState> {
  const me = await getProfile();
  if (!me) return { error: "Your session ended. Sign in again." };
  const password = String(form.get("password") ?? "");
  if (!password) return { error: "Enter your sign-in password." };

  const supabase = await createClient();
  const { error: checkError } = await supabase.auth.signInWithPassword({ email: me.email, password });
  if (checkError) return { error: "That password isn't right." };

  const code = newResetCode();
  const admin = createAdminClient();
  const { error } = await admin.from("cpin_resets").upsert({
    user_id: me.id,
    code_hash: hashSecret(code),
    expires_at: new Date(Date.now() + RESET_MINUTES * 60000).toISOString(),
    attempts: 0,
  });
  if (error) return { error: error.message };

  const sent = await sendEmail({
    to: [me.email],
    subject: "Your Cadence code to reset your CPIN",
    text: `Your code is ${code}. It works for ${RESET_MINUTES} minutes. If you didn't ask for it, ignore this email.`,
    html: `<p>Your code to reset your CPIN is <strong style="font-size:20px;letter-spacing:3px">${esc(code)}</strong>.</p><p>It works for ${RESET_MINUTES} minutes. If you didn't ask for it, ignore this email.</p>`,
  });
  if (!sent.sent) {
    await admin.from("cpin_resets").delete().eq("user_id", me.id);
    return { error: sent.error ? `We couldn't send the email: ${sent.error}` : "Email isn't set up yet, so we can't send the code. Ask an admin." };
  }
  return { sent: true };
}

/** Forgot CPIN, step 2: the emailed code plus a new CPIN. */
export async function confirmReset(_prev: ResetState, form: FormData): Promise<ResetState> {
  const me = await getProfile();
  if (!me) return { error: "Your session ended. Sign in again." };
  const code = String(form.get("code") ?? "").trim();
  const pin = String(form.get("pin") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  if (!/^\d{6}$/.test(code)) return { sent: true, error: "The code is 6 digits." };
  if (!isValidPin(pin)) return { sent: true, error: PIN_RULE };
  if (pin !== confirm) return { sent: true, error: "The two CPINs don't match." };

  const admin = createAdminClient();
  const { data: row } = await admin.from("cpin_resets").select("*").eq("user_id", me.id).maybeSingle();
  if (!row || new Date(row.expires_at) < new Date()) {
    return { error: "That code expired. Start again." };
  }
  if (row.attempts >= MAX_TRIES) {
    await admin.from("cpin_resets").delete().eq("user_id", me.id);
    return { error: "Too many wrong codes. Start again." };
  }
  if (!checkSecret(code, row.code_hash)) {
    await admin.from("cpin_resets").update({ attempts: row.attempts + 1 }).eq("user_id", me.id);
    return { sent: true, error: "That code isn't right." };
  }
  const { error } = await admin
    .from("cpins")
    .upsert({ user_id: me.id, pin_hash: hashSecret(pin), failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString() });
  if (error) return { sent: true, error: error.message };
  await admin.from("cpin_resets").delete().eq("user_id", me.id);
  await setUnlocked(me.id);
  redirect(homeFor[me.role]);
}
