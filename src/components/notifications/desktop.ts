// Chrome (browser) alerts. The person turns them on in Settings; the choice is kept per browser.
export const DESKTOP_KEY = "cadence-desktop-alerts";

export const desktopSupported = () => typeof window !== "undefined" && "Notification" in window;

/** On when the browser allows alerts for this site and the person hasn't switched them off here. */
export const desktopEnabled = () =>
  desktopSupported() && Notification.permission === "granted" && localStorage.getItem(DESKTOP_KEY) !== "off";

export function showDesktopAlert(title: string, body: string, href: string | null) {
  try {
    const n = new Notification(title, { body, icon: "/notify-icon.png", tag: title + body });
    n.onclick = () => {
      window.focus();
      if (href) window.location.href = href;
      n.close();
    };
  } catch {
    /* some browsers only allow alerts from a service worker; the bell still shows it */
  }
}
