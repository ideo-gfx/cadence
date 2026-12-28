import { createAdminClient } from "@/lib/supabase/admin";

/** The only details of a colleague that any signed-in screen needs to name them. */
export type DirectoryPerson = {
  id: string;
  full_name: string;
  email: string;
  role: string;
  manager_id: string | null;
  active: boolean;
};

/**
 * Names for colleagues the viewer can't read under row-level security (their
 * manager, a reviewer, a project lead). Server only, and only after checking
 * the viewer is signed in. Never add personal details to the column list.
 */
export async function directory(ids?: string[]): Promise<DirectoryPerson[]> {
  if (ids && ids.length === 0) return [];
  let q = createAdminClient().from("profiles").select("id, full_name, email, role, manager_id, active").order("full_name");
  if (ids) q = q.in("id", ids);
  const { data } = await q;
  return (data ?? []) as DirectoryPerson[];
}
