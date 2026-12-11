"use server";

import { revalidatePath } from "next/cache";
import { canEditProjects, createClient, getProfile } from "@/lib/supabase/server";

export type ActionState = { ok: boolean; message: string } | null;

async function requireEditor() {
  const me = await getProfile();
  if (!me || !canEditProjects(me)) throw new Error("You don't have permission to edit projects.");
  return me;
}

const friendly = (message: string) =>
  message.includes("projects_name_key") ? "A project with that name already exists." : message;

export async function addProject(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    const me = await requireEditor();
    const name = String(form.get("name") ?? "").trim();
    if (!name) return { ok: false, message: "Enter a name." };
    const supabase = await createClient();
    const { error } = await supabase.from("projects").insert({ name, created_by: me.id });
    if (error) return { ok: false, message: friendly(error.message) };
    revalidatePath("/projects");
    return { ok: true, message: `Added ${name}.` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function updateProject(_prev: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireEditor();
    const id = String(form.get("id") ?? "");
    const name = String(form.get("name") ?? "").trim();
    const active = form.get("active") === "on";
    const lead = String(form.get("lead_id") ?? "") || null;
    if (!name) return { ok: false, message: "Enter a name." };
    const supabase = await createClient();
    // Ask for the row back: row-level security turns a refused update into zero rows, not an error.
    const { data, error } = await supabase.from("projects").update({ name, active, lead_id: lead }).eq("id", id).select("id");
    if (error) return { ok: false, message: friendly(error.message) };
    if (!data?.length) return { ok: false, message: "Couldn't save. You may not have permission to edit this project." };
    revalidatePath("/projects");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
