"use server";

import { createClient, getProfile } from "@/lib/supabase/server";

export type NotificationItem = {
  id: string;
  category: string;
  title: string;
  body: string;
  href: string | null;
  read_at: string | null;
  created_at: string;
};

/** The latest alerts for the signed-in person. Row-level security limits it to their own. */
export async function listNotifications(): Promise<{ items: NotificationItem[]; unread: number }> {
  if (!(await getProfile())) return { items: [], unread: 0 };
  const supabase = await createClient();
  const [{ data }, { count }] = await Promise.all([
    supabase.from("notifications").select("id, category, title, body, href, read_at, created_at").order("created_at", { ascending: false }).limit(20),
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
  ]);
  return { items: (data ?? []) as NotificationItem[], unread: count ?? 0 };
}

export async function markRead(id: string) {
  const supabase = await createClient();
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id).is("read_at", null);
}

export async function markAllRead() {
  const supabase = await createClient();
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
}
