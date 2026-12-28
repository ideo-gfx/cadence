// This browser's side of push notifications.
import { DESKTOP_KEY } from "./desktop";
import { getPushKey, removePushSubscription, savePushSubscription } from "./push-actions";

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function registration() {
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

const keyBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Subscribes this device if the person allowed alerts and hasn't paused them. True when push is active. */
export async function syncPush(): Promise<boolean> {
  try {
    if (!pushSupported() || Notification.permission !== "granted" || localStorage.getItem(DESKTOP_KEY) === "off") return false;
    const key = await getPushKey();
    if (!key) return false;
    const reg = await registration();
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
    const { endpoint, keys } = sub.toJSON();
    return await savePushSubscription({ endpoint: endpoint ?? "", p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" });
  } catch (e) {
    console.warn("Push alerts could not be set up:", e);
    return false;
  }
}

export async function stopPush() {
  if (!pushSupported()) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!sub) return;
  await removePushSubscription(sub.endpoint);
  await sub.unsubscribe();
}
