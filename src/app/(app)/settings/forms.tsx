"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { DESKTOP_KEY, desktopSupported } from "@/components/notifications/desktop";
import { pushSupported, stopPush, syncPush } from "@/components/notifications/push";
import { sendTestPush } from "@/components/notifications/push-actions";
import { Button, Field, Input, Notice, cx } from "@/components/ui";
import { THEME_COOKIE, type Theme } from "@/lib/theme";
import { cancelProfileChange, changePassword, requestProfileChange, setNotificationPref, type ActionState } from "./actions";

export function PasswordForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(changePassword, null);
  return (
    <form action={action} key={state?.ok ? "done" : "form"} className="max-w-sm space-y-4">
      <Field label="Current password">
        <Input name="current" type="password" required autoComplete="current-password" />
      </Field>
      <Field label="New password" hint="At least 8 characters.">
        <Input name="password" type="password" required minLength={8} autoComplete="new-password" />
      </Field>
      <Field label="Type the new password again">
        <Input name="confirm" type="password" required minLength={8} autoComplete="new-password" />
      </Field>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Saving…" : "Change password"}</Button>
        {state && <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice>}
      </div>
    </form>
  );
}

export function ProfileForm({
  name,
  code,
  designation,
  isAdmin,
  idChangesLeft,
  blocked,
}: {
  name: string;
  code: string;
  designation: string;
  isAdmin: boolean;
  idChangesLeft: number;
  /** A request is already waiting, so no new one. */
  blocked: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(requestProfileChange, null);
  const idLocked = !isAdmin && !!code && idChangesLeft <= 0;
  return (
    <form action={action} className="max-w-sm space-y-4">
      <Field label="Full name">
        <Input name="full_name" defaultValue={name} required disabled={blocked} />
      </Field>
      <Field
        label="Employee ID"
        hint={
          isAdmin
            ? undefined
            : code
              ? `You can change this ${idChangesLeft} more time${idChangesLeft === 1 ? "" : "s"} (3 in total).`
              : "Setting it for the first time doesn't use up a change."
        }
      >
        <Input name="employee_code" defaultValue={code} disabled={blocked || idLocked} />
      </Field>
      <Field label="Designation">
        <Input name="designation" defaultValue={designation} disabled={blocked} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending || blocked}>
          {pending ? "Sending…" : isAdmin ? "Save" : "Request change"}
        </Button>
        {state && <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice>}
      </div>
    </form>
  );
}

export function CancelRequest({ id }: { id: string }) {
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        variant="ghost"
        size="sm"
        disabled={pending}
        onClick={() => start(async () => setMsg((await cancelProfileChange(id)).message))}
      >
        Cancel request
      </Button>
      {msg && <Notice tone="danger">{msg}</Notice>}
    </span>
  );
}

export function NotificationToggle({ category, label, hint, enabled }: { category: string; label: string; hint: string; enabled: boolean }) {
  const [on, setOn] = useState(enabled);
  const [pending, start] = useTransition();
  return (
    <li className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-fg">{label}</p>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={pending}
        onClick={() => {
          const next = !on;
          setOn(next);
          start(async () => {
            const r = await setNotificationPref(category, next);
            if (!r?.ok) setOn(!next);
          });
        }}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? "bg-primary" : "bg-line-subtle"}`}
      >
        <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
      </button>
    </li>
  );
}

type Desktop = "unsupported" | "ios" | "default" | "denied" | "on" | "off";

/** Asks for permission to send push notifications to this device, and lets the person pause them. */
export function DesktopAlerts() {
  const [state, setState] = useState<Desktop | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    // iPhone and iPad only allow push from the app added to the home screen.
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const read = (): Desktop =>
      !desktopSupported() || !pushSupported()
        ? ios ? "ios" : "unsupported"
        : Notification.permission === "granted"
          ? localStorage.getItem(DESKTOP_KEY) === "off"
            ? "off"
            : "on"
          : Notification.permission;
    setState(read());
  }, []);
  if (!state) return null;

  async function enable() {
    localStorage.removeItem(DESKTOP_KEY);
    const result = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (result !== "granted") return setState(result === "denied" ? "denied" : "default");
    setState("on");
    setMsg((await syncPush()) ? "" : "Couldn't set up push on this device. Alerts still pop up while Cadence is open.");
  }

  async function pause() {
    localStorage.setItem(DESKTOP_KEY, "off");
    setState("off");
    setMsg("");
    await stopPush();
  }

  async function test() {
    setBusy(true);
    setMsg("");
    const sent = (await syncPush()) && (await sendTestPush());
    setMsg(sent ? "Test sent. It should appear in a few seconds." : "Couldn't send a test to this device.");
    setBusy(false);
  }

  return (
    <div className="mt-4 rounded-lg border border-line-subtle bg-subtle p-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium text-fg">Push notifications</p>
          <p className="text-xs text-muted">
            {state === "on" && "Alerts arrive on this device, even when Cadence is closed."}
            {state === "off" && "Paused on this device."}
            {state === "default" && "Get alerts on this device, even when Cadence is closed."}
            {state === "denied" && "Blocked for Cadence on this device."}
            {state === "ios" && "On iPhone or iPad, install the app first (see Install App above), then turn this on from the app. Needs iOS 16.4 or later."}
            {state === "unsupported" && "This browser doesn't support push notifications."}
          </p>
        </div>
        {(state === "default" || state === "off") && <Button size="sm" onClick={enable}>Turn on</Button>}
        {state === "on" && (
          <div className="flex shrink-0 gap-2">
            <Button size="sm" variant="ghost" disabled={busy} onClick={test}>Send test</Button>
            <Button size="sm" variant="ghost" onClick={pause}>Pause</Button>
          </div>
        )}
      </div>
      {msg && <p role="status" className="mt-2 text-xs text-fg-secondary">{msg}</p>}
      {state === "denied" && (
        <p className="mt-2 text-xs text-fg-secondary">
          To allow them, open your browser&apos;s site settings (or your phone&apos;s app settings for Cadence), set Notifications to Allow, then reload this page.
        </p>
      )}
    </div>
  );
}

const themeOptions: { value: Theme; label: string; hint: string }[] = [
  { value: "dark", label: "Dark", hint: "Easy on the eyes. The default." },
  { value: "light", label: "Light", hint: "Bright and paper-like." },
  { value: "system", label: "System", hint: "Match your device." },
];

/** Picks dark, light or system. Applies at once and is remembered in a cookie. */
export function ThemeChoice({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState<Theme>(initial);
  const choose = (t: Theme) => {
    setTheme(t);
    document.documentElement.setAttribute("data-theme", t);
    document.cookie = `${THEME_COOKIE}=${t}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <div role="radiogroup" aria-label="Theme" className="mt-3 grid gap-3 sm:grid-cols-3">
      {themeOptions.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={theme === o.value}
          onClick={() => choose(o.value)}
          className={cx(
            "rounded-lg border p-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus",
            theme === o.value ? "border-primary bg-primary-light" : "border-line-subtle hover:bg-hover",
          )}
        >
          <span
            aria-hidden
            className={cx(
              "mb-2 flex h-14 items-end gap-1 overflow-hidden rounded-md border border-line-subtle p-1.5",
              o.value === "dark" && "bg-[#121214]",
              o.value === "light" && "bg-white",
              o.value === "system" && "bg-[linear-gradient(135deg,#ffffff_50%,#121214_50%)]",
            )}
          >
            <span className="h-3 w-4 rounded-sm bg-[#b92d63]" />
            <span className="h-6 w-4 rounded-sm bg-[#c73870]" />
            <span className="h-4 w-4 rounded-sm bg-[#d44784]" />
          </span>
          <span className="block text-sm font-medium text-fg">{o.label}</span>
          <span className="block text-xs text-muted">{o.hint}</span>
        </button>
      ))}
    </div>
  );
}
