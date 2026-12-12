"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { DESKTOP_KEY, desktopSupported, showDesktopAlert } from "@/components/notifications/desktop";
import { Button, Field, Input, Notice } from "@/components/ui";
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

type Desktop = "unsupported" | "default" | "denied" | "on" | "off";

/** Asks Chrome for permission to show Cadence alerts, and lets the person pause them on this browser. */
export function DesktopAlerts() {
  const [state, setState] = useState<Desktop | null>(null);
  useEffect(() => {
    const read = (): Desktop =>
      !desktopSupported()
        ? "unsupported"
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
    if (result === "granted") {
      setState("on");
      showDesktopAlert("Cadence alerts are on", "You'll see new alerts here while Cadence is open in Chrome.", null);
    } else setState(result === "denied" ? "denied" : "default");
  }

  return (
    <div className="mt-4 rounded-lg border border-line-subtle bg-subtle p-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium text-fg">Browser alerts</p>
          <p className="text-xs text-muted">
            {state === "on" && "Alerts pop up on this computer while Cadence is open in your browser."}
            {state === "off" && "Paused on this browser."}
            {state === "default" && "Get a pop-up in Chrome when a new alert arrives."}
            {state === "denied" && "Blocked for this site in Chrome."}
            {state === "unsupported" && "This browser doesn't support site alerts."}
          </p>
        </div>
        {(state === "default" || state === "off") && <Button size="sm" onClick={enable}>Turn on</Button>}
        {state === "on" && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              localStorage.setItem(DESKTOP_KEY, "off");
              setState("off");
            }}
          >
            Pause
          </Button>
        )}
      </div>
      {state === "denied" && (
        <p className="mt-2 text-xs text-fg-secondary">
          To allow them, click the lock icon next to the address bar, open Site settings, set Notifications to Allow, then reload this page.
        </p>
      )}
    </div>
  );
}
