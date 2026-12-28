// Service worker: makes Cadence installable and shows push notifications.
// It caches nothing: every request goes straight to the network.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});

self.addEventListener("push", (e) => {
  let data = {};
  try {
    data = e.data.json();
  } catch {
    /* show a generic alert below */
  }
  // A push must always show something, or the browser may withdraw permission.
  e.waitUntil(
    self.registration.showNotification(data.title || "Cadence", {
      body: data.body || "",
      icon: "/notify-icon.png",
      badge: "/notify-badge.png",
      data: { href: data.href || "/home" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.href || "/home", self.location.origin).href;
  e.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (open) {
        await open.focus();
        // navigate() is refused for windows this worker doesn't control yet.
        return open.navigate(url).catch(() => self.clients.openWindow(url));
      }
      return self.clients.openWindow(url);
    })(),
  );
});
