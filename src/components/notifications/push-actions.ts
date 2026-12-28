"use server";

import { cookies } from "next/headers";
import { isPushEndpoint, pushKeys, sendPush } from "@/lib/push";
import { PUSH_COOKIE } from "@/lib/push-names";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";

export async function getPushKey(): Promise<string | null> {
  if (!(await getProfile())) return null;
  return (await pushKeys(createAdminClient()))?.publicKey ?? null;
}

/** Links this device to the signed-in person. A shared device moves to whoever signed in last. */
export async function savePushSubscription(sub: { endpoint: string; p256dh: string; auth: string }): Promise<boolean> {
  const me = await getProfile();
  if (!me || !isPushEndpoint(sub.endpoint) || !sub.p256dh || !sub.auth) return false;
  const { data, error } = await createAdminClient()
    .from("push_subscriptions")
    .upsert({ user_id: me.id, endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth }, { onConflict: "endpoint" })
    .select("id")
    .single();
  if (error) return false;
  // Signing out uses this to stop alerts to this device.
  (await cookies()).set(PUSH_COOKIE, data.id as string, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  return true;
}

export async function removePushSubscription(endpoint: string) {
  const me = await getProfile();
  if (!me) return;
  await createAdminClient().from("push_subscriptions").delete().eq("endpoint", endpoint).eq("user_id", me.id);
}

export async function sendTestPush(): Promise<boolean> {
  const me = await getProfile();
  if (!me) return false;
  return (await sendPush(createAdminClient(), [me.id], { title: "Cadence test alert", body: "Push notifications work on this device.", href: "/settings" })) > 0;
}
