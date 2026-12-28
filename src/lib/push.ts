import webpush from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";

// Web push: alerts delivered by the browser's push service, even when Cadence is closed.
// Server only.

type Db = ReturnType<typeof createAdminClient>;
export type PushMessage = { title: string; body?: string; href?: string };

/** Push services of Chrome/Android, Safari/iOS, Firefox and Edge. Nothing else is ever called. */
export function isPushEndpoint(endpoint: string) {
  try {
    const u = new URL(endpoint);
    return (
      u.protocol === "https:" &&
      ["fcm.googleapis.com", ".push.apple.com", ".push.services.mozilla.com", ".notify.windows.com"].some((h) =>
        h.startsWith(".") ? u.hostname.endsWith(h) : u.hostname === h,
      )
    );
  } catch {
    return false;
  }
}

/** The server's key pair, created on first use. BA and GA share the database, so they share the keys. */
export async function pushKeys(db: Db): Promise<{ publicKey: string; privateKey: string } | null> {
  const read = () => db.from("push_keys").select("public_key, private_key").eq("id", 1).maybeSingle();
  const first = await read();
  let data = first.data;
  if (first.error) return null; // migration 0048 not run yet
  if (!data) {
    const k = webpush.generateVAPIDKeys();
    // If two requests race, the first insert wins and both read the same pair back.
    await db.from("push_keys").insert({ id: 1, public_key: k.publicKey, private_key: k.privateKey });
    ({ data } = await read());
  }
  return data ? { publicKey: data.public_key as string, privateKey: data.private_key as string } : null;
}

/** Sends to every device of these people. Returns how many were accepted. */
export async function sendPush(db: Db, userIds: string[], msg: PushMessage): Promise<number> {
  const { data: subs } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").in("user_id", userIds);
  if (!subs?.length) return 0;
  const keys = await pushKeys(db);
  if (!keys) return 0;
  // PIP details are private, so they stay off the lock screen.
  const body = msg.href?.startsWith("/pip") ? "Open Cadence to read it." : (msg.body ?? "").slice(0, 200);
  const payload = JSON.stringify({ title: msg.title.slice(0, 120), body, href: msg.href ?? "/home" });
  const results = await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          vapidDetails: { subject: "mailto:cadence@mail.ideogfx.com", ...keys },
          TTL: 12 * 60 * 60,
          urgency: "high",
          timeout: 5000,
        });
        return true;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        // The device uninstalled the app or withdrew permission.
        if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
        else console.error("[push] send failed:", code ?? e);
        return false;
      }
    }),
  );
  return results.filter(Boolean).length;
}
