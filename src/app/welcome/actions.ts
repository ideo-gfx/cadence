"use server";

import { redirect } from "next/navigation";
import { createClient, getProfile, homeFor } from "@/lib/supabase/server";

export type State = { error: string } | null;

const MIN_PASSWORD = 8;

/** Replaces the temporary password with one the person chose, then opens Cadence. */
export async function setOwnPassword(_prev: State, form: FormData): Promise<State> {
  const me = await getProfile();
  if (!me) return { error: "Your session ended. Sign in again with your temporary password." };
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  if (password.length < MIN_PASSWORD) return { error: `Use at least ${MIN_PASSWORD} characters.` };
  if (password !== confirm) return { error: "The two passwords don't match." };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return {
      error: /different from the old/i.test(error.message)
        ? "Choose a password that's different from the temporary one."
        : error.message,
    };
  }
  const { error: flagError } = await supabase.rpc("password_changed");
  if (flagError) return { error: flagError.message };

  redirect(homeFor[me.role]);
}
