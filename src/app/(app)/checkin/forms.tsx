"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Badge, Button, Field, Icon, Input, Notice, Select, DateField, TimeField, buttonClass, cx } from "@/components/ui";
import { Popover } from "@/components/ui/Popover";
import { LEAVE_TYPES, leaveTypeLabel, type LeaveType } from "@/lib/leave";
import { breakLabel, hm, onLeaveText, workedHours, type Punch } from "@/lib/punches";
import { WORKDAY_HOURS } from "@/lib/workday";
import {
  cancelRegularisation,
  checkIn,
  checkOut,
  checkOutWithHalfDay,
  type PlaceInput,
  endBreak,
  leaveLeft,
  markLocation,
  startBreak,
  decideRegularisation,
  requestRegularisation,
  saveOffice,
  type ActionState,
  type Result,
} from "./actions";

/** Check in / check out. Asks the browser for the location once, at check-in. */
export type PunchState = { checkInAt: string; breakMinutes: number; onBreakSince: string | null };

type Step = null | "short" | "leave" | "break";
const BREAK_KINDS = ["lunch", "short", "personal"] as const;

/** A centred window over a dimmed page. */
function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cx("w-full rounded-2xl border border-line-subtle bg-surface p-6 shadow-meld-md", wide ? "max-w-2xl" : "max-w-md")}>
        <h2 className="text-lg font-semibold text-fg">{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Reads the position for check-out. Never blocks the check-out: a refusal or a timeout is recorded as "not shared". */
/**
 * Reads the position. Laptops often can't give a high-accuracy fix (no GPS), so a
 * failure that isn't a blocked permission is retried once with the coarser
 * Wi-Fi/network fix, which is plenty for Office vs Work from home.
 */
function locate(): Promise<GeolocationPosition | GeolocationPositionError> {
  const once = (o: PositionOptions) =>
    new Promise<GeolocationPosition | GeolocationPositionError>((resolve) => navigator.geolocation.getCurrentPosition(resolve, resolve, o));
  return once({ enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }).then((r) =>
    "code" in r && r.code !== r.PERMISSION_DENIED ? once({ enableHighAccuracy: false, timeout: 20000, maximumAge: 120000 }) : r,
  );
}

function readPlace(): Promise<PlaceInput> {
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) return Promise.resolve({ location: "unavailable" });
  return locate().then((r) =>
    "code" in r
      ? { location: r.code === r.PERMISSION_DENIED ? "denied" : "unavailable" }
      : { lat: r.coords.latitude, lng: r.coords.longitude, accuracy: r.coords.accuracy, location: "ok" },
  );
}

export function CheckInButton({ checkedIn, checkedOut, offReason, dateLabel, leave = null, punch }: { checkedIn: boolean; checkedOut: boolean; offReason: string | null; dateLabel: string; leave?: "approved" | "pending" | null; punch?: PunchState }) {
  const [ask, setAsk] = useState(false);
  const [step, setStep] = useState<Step>(null);
  const [menu, setMenu] = useState(false);
  const chevron = useRef<HTMLButtonElement>(null);
  const [kind, setKind] = useState<(typeof BREAK_KINDS)[number]>("lunch");
  const [leaveType, setLeaveType] = useState<LeaveType>("casual");
  const [left, setLeft] = useState<Partial<Record<LeaveType, number | null>> | null>(null);
  const [worked, setWorked] = useState(0);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Result | null>(null);
  const [hint, setHint] = useState("");

  const run = (p: Promise<Result>) =>
    start(async () => {
      const r = await p;
      setMsg(r);
      if (r.ok) setStep(null);
    });

  useEffect(() => {
    if (step === "leave" && !left) leaveLeft().then(setLeft);
  }, [step, left]);

  /** Runs a check-out action with the position read first, so the check-out location is saved. */
  const runOut = (fn: (where: PlaceInput) => Promise<Result>) =>
    start(async () => {
      const r = await fn(await readPlace());
      setMsg(r);
      if (r.ok) setStep(null);
    });

  /** Check out; under the full day it asks first. */
  const tryCheckOut = () => {
    setMenu(false);
    setMsg(null);
    const w = punch ? workedHours({ check_in_at: punch.checkInAt, check_out_at: null, break_minutes: punch.breakMinutes, on_break_since: punch.onBreakSince } as Punch) : WORKDAY_HOURS;
    setWorked(w);
    if (w < WORKDAY_HOURS) setStep("short");
    else runOut((w) => checkOut(w));
  };

  const doCheckIn = (confirmed = false) => {
    if (offReason && !confirmed) {
      setAsk(true);
      return;
    }
    setAsk(false);
    setMsg(null);
    setHint("");
    if (!("geolocation" in navigator)) {
      run(checkIn({ location: "unavailable" }));
      return;
    }
    start(async () => {
      const r = await locate();
      if ("code" in r && r.code === r.PERMISSION_DENIED)
        setHint("Location is blocked. To turn it on, tap the lock icon in the address bar, set Location to Allow, then reload. Your manager will see that location wasn't shared.");
      const outcome: Parameters<typeof checkIn>[0] =
        "code" in r
          ? { location: r.code === r.PERMISSION_DENIED ? "denied" : "unavailable" }
          : { lat: r.coords.latitude, lng: r.coords.longitude, accuracy: r.coords.accuracy, location: "ok" };
      setMsg(await checkIn(outcome));
    });
  };

  if (checkedOut) return <p className="text-sm text-muted">Done for today.</p>;
  // Approved leave switches both off. Leave still waiting only stops a new check-in, so nobody is left unable to check out.
  if (leave === "approved" || (leave === "pending" && !checkedIn))
    return (
      <div className="flex flex-col items-end gap-2">
        <Button disabled>{checkedIn ? "Check out" : "Check in"}</Button>
        <p className="max-w-xs text-right text-sm text-muted">{onLeaveText(leave, "check in")}</p>
      </div>
    );
  const short = Math.max(0, WORKDAY_HOURS - worked);
  return (
    <div className="flex flex-col items-end gap-2">
      {!checkedIn ? (
        <Button disabled={pending} onClick={() => doCheckIn()}>
          {pending ? "Getting your location…" : "Check in"}
        </Button>
      ) : punch?.onBreakSince ? (
        <div className="flex gap-2">
          <Button disabled={pending} onClick={() => run(endBreak())}>{pending ? "…" : "Resume work"}</Button>
          <Button variant="secondary" disabled={pending} onClick={tryCheckOut}>Check out</Button>
        </div>
      ) : (
        <div className="flex">
          <Button disabled={pending} className="rounded-r-none" onClick={tryCheckOut}>{pending ? "Checking out…" : "Check out"}</Button>
          <button
            ref={chevron}
            type="button"
            disabled={pending}
            aria-label="More check-out options"
            aria-haspopup="menu"
            aria-expanded={menu}
            className={cx(buttonClass(), "rounded-l-none border-l border-white/25 !px-3")}
            onClick={() => setMenu((o) => !o)}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-4"><path d="m6 9 6 6 6-6" /></svg>
          </button>
          <Popover anchor={chevron} open={menu} onClose={() => setMenu(false)} role="menu" aria-label="Check-out options" className="w-64 p-1">
            <button type="button" role="menuitem" className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-hover" onClick={() => { setMenu(false); setStep("break"); }}>
              <span className="block text-sm font-medium text-fg">Take a break</span>
              <span className="block text-xs text-muted">Pause your hours. Come back with Resume.</span>
            </button>
            <button type="button" role="menuitem" className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-hover" onClick={tryCheckOut}>
              <span className="block text-sm font-medium text-fg">Check out</span>
              <span className="block text-xs text-muted">End your day.</span>
            </button>
          </Popover>
        </div>
      )}
      {ask && !checkedIn && (
        <div className="max-w-xs rounded-lg border border-warning/40 p-3 text-right">
          <p className="text-sm text-fg">
            {dateLabel} is a day off ({offReason}). You&apos;re working on it. Is this the right date?
          </p>
          <div className="mt-2 flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setAsk(false)}>No</Button>
            <Button size="sm" disabled={pending} onClick={() => doCheckIn(true)}>Yes, check in</Button>
          </div>
        </div>
      )}
      {msg && !msg.ok && !step && <Notice tone="danger">{msg.message}</Notice>}
      {hint && <Notice className="max-w-xs text-right">{hint}</Notice>}

      {step === "break" && (
        <Dialog title="Start a break" onClose={() => setStep(null)}>
          <p className="mt-1 text-sm text-muted">What kind of break?</p>
          <div className="mt-4 grid gap-2">
            {BREAK_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={cx("rounded-lg border px-4 py-2.5 text-left text-sm font-medium", kind === k ? "border-primary bg-primary-light text-fg" : "border-line-strong text-fg hover:bg-hover")}
              >
                {breakLabel[k]}
              </button>
            ))}
          </div>
          <p className="mt-4 text-xs text-muted">Break time is taken out of your worked hours and shown to your manager.</p>
          {msg && !msg.ok && <Notice tone="danger" className="mt-3">{msg.message}</Notice>}
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setStep(null)}>Cancel</Button>
            <Button disabled={pending} onClick={() => run(startBreak(kind))}>{pending ? "Starting…" : "Start break"}</Button>
          </div>
        </Dialog>
      )}

      {step === "short" && (
        <Dialog title={`Check out with less than ${WORKDAY_HOURS}h of work?`} onClose={() => setStep(null)} wide>
          <p className="mt-1 text-sm text-muted">
            You&apos;ve worked {hm(worked)} today. Your day needs {WORKDAY_HOURS}h, so you&apos;d be {hm(short)} short.
          </p>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-subtle">
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (worked / WORKDAY_HOURS) * 100)}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-muted">{hm(worked)} of {WORKDAY_HOURS}h</p>
          <p className="mt-4 text-sm text-muted">Stepping away for a bit? Add it as a break and keep your day open.</p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => setStep(null)}>Keep working</Button>
            <Button variant="secondary" onClick={() => setStep("break")}>Add as a break</Button>
            <Button onClick={() => setStep("leave")}>Yes, check out</Button>
          </div>
        </Dialog>
      )}

      {step === "leave" && (
        <Dialog title="You're leaving early. Apply a half-day leave?" onClose={() => setStep(null)} wide>
          <p className="mt-1 text-sm text-muted">
            You&apos;ll be {hm(short)} short today. A half-day leave for today covers it, and your manager approves it as usual.
          </p>
          <div className="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Leave type">
            {LEAVE_TYPES.map((t) => {
              const days = left?.[t];
              return (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={leaveType === t}
                  onClick={() => setLeaveType(t)}
                  className={cx("rounded-lg border px-3 py-2 text-left text-sm", leaveType === t ? "border-primary bg-primary-light text-fg" : "border-line-strong text-fg hover:bg-hover")}
                >
                  <span className="block font-medium">{leaveTypeLabel[t]}</span>
                  <span className="block text-xs text-muted">{days === undefined ? "…" : days === null ? "No limit" : `${days} left`}</span>
                </button>
              );
            })}
          </div>
          {msg && !msg.ok && <Notice tone="danger" className="mt-3">{msg.message}</Notice>}
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            <Button variant="secondary" onClick={() => setStep(null)}>Cancel</Button>
            <button type="button" disabled={pending} onClick={() => runOut((w) => checkOut(w))} className="px-2 text-sm font-medium text-brand-fg underline underline-offset-4 disabled:opacity-50">
              Check out without leave
            </button>
            <Button disabled={pending} onClick={() => runOut((w) => checkOutWithHalfDay(leaveType, w))}>
              {pending ? "Sending…" : "Apply half-day leave & check out"}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function RegulariseForm({ today }: { today: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(requestRegularisation, null);
  return (
    <form action={action} key={state?.ok ? "done" : "form"} className="grid max-w-xl gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date">
          <DateField name="date" max={today} defaultValue={today} required />
        </Field>
        <Field label="What to correct">
          <Select name="kind" defaultValue="missing_out">
            <option value="missing_in">Missing check-in</option>
            <option value="missing_out">Missing check-out</option>
            <option value="wrong_mode">Wrong Office / Work from home</option>
            <option value="other">Other</option>
          </Select>
        </Field>
        <Field label="Check-in time" hint="Leave blank to keep the recorded one.">
          <TimeField name="req_in" />
        </Field>
        <Field label="Check-out time">
          <TimeField name="req_out" />
        </Field>
        <Field label="Worked from">
          <Select name="mode" defaultValue="">
            <option value="">Keep as recorded</option>
            <option value="office">Office</option>
            <option value="wfh">Work from home</option>
          </Select>
        </Field>
      </div>
      <Field label="Reason">
        <Input name="reason" required placeholder="Forgot to check out, left for a client visit" />
      </Field>
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Sending…" : "Send for approval"}</Button>
        {state && <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice>}
      </div>
    </form>
  );
}

export function CancelRequest({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button variant="ghost" size="sm" disabled={pending} onClick={() => start(async () => void (await cancelRegularisation(id)))}>
      Cancel
    </Button>
  );
}

export function DecideButtons({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const go = (approve: boolean) =>
    start(async () => {
      const r = await decideRegularisation(id, approve, note);
      setErr(r.ok ? "" : r.message);
    });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input className="w-48" placeholder="Note (needed to send back)" value={note} onChange={(e) => setNote(e.target.value)} />
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => go(false)}>
        Send back
      </Button>
      <Button size="sm" disabled={pending} onClick={() => go(true)}>
        Approve
      </Button>
      {err && <Notice tone="danger">{err}</Notice>}
    </div>
  );
}

export function OfficeForm({ s }: { s: { office_name: string; office_lat: number | null; office_lng: number | null; radius_m: number; grace_min: number; shift_start: string; shift_end: string } }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveOffice, null);
  const [pos, setPos] = useState<{ lat: string; lng: string } | null>(null);
  const useHere = () =>
    navigator.geolocation?.getCurrentPosition((p) => setPos({ lat: String(p.coords.latitude), lng: String(p.coords.longitude) }));
  return (
    <form action={action} className="grid max-w-xl gap-4" key={pos ? `${pos.lat},${pos.lng}` : "form"}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Latitude">
          <Input name="lat" defaultValue={pos?.lat ?? s.office_lat ?? ""} required inputMode="decimal" />
        </Field>
        <Field label="Longitude">
          <Input name="lng" defaultValue={pos?.lng ?? s.office_lng ?? ""} required inputMode="decimal" />
        </Field>
        <Field label="Radius (metres)" hint="Within this distance counts as Office.">
          <Input name="radius" type="number" min={20} max={5000} defaultValue={s.radius_m} required />
        </Field>
        <Field label="Late after (minutes past shift start)">
          <Input name="grace" type="number" min={0} max={120} defaultValue={s.grace_min} required />
        </Field>
        <Field label="Shift starts">
          <TimeField name="shift_start" defaultValue={s.shift_start.slice(0, 5)} required />
        </Field>
        <Field label="Shift ends">
          <TimeField name="shift_end" defaultValue={s.shift_end.slice(0, 5)} required />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending}>{pending ? "Saving…" : "Save office"}</Button>
        <Button type="button" variant="secondary" onClick={useHere}>
          Use my current location
        </Button>
        {state && <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice>}
      </div>
    </form>
  );
}

/** Option B: the "Location not shared" pill with a round refresh button beside it. The button asks first, then fetches the position again and updates today's check-in. */
export function MarkLocation({ tone = "warning" }: { tone?: "warning" | "neutral" }) {
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const go = () => {
    setMsg(null);
    if (!("geolocation" in navigator)) {
      setAsk(false);
      setMsg("This browser can't share location.");
      return;
    }
    start(async () => {
      const pos = await locate();
      if ("code" in pos) {
        setAsk(false);
        setMsg(
          pos.code === pos.PERMISSION_DENIED
            ? "Location is blocked. Tap the lock icon in the address bar, set Location to Allow, then try again."
            : "Couldn't get your location. Check that your device's location service is on and you're online, then try again.",
        );
        return;
      }
      const r = await markLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
      setAsk(false);
      if (!r.ok) setMsg(r.message);
    });
  };
  return (
    <span className="inline-flex flex-col items-start">
      <span className="inline-flex items-center gap-2">
        <Badge tone={tone}>Location not shared</Badge>
        <button
          type="button"
          onClick={() => setAsk((v) => !v)}
          disabled={pending}
          title="Mark location"
          aria-label="Mark location: refresh your location"
          className="inline-flex size-6 items-center justify-center rounded-full border border-line-strong text-fg-secondary hover:bg-hover hover:text-fg disabled:opacity-60"
        >
          <Icon name="rotate-cw" size={14} className={pending ? "animate-spin" : undefined} />
        </button>
      </span>
      {ask && (
        <span role="alertdialog" className="mt-2 flex max-w-xs flex-col gap-2 rounded-lg border border-line-strong bg-surface p-3 text-xs text-fg">
          <span>Fetch your location again and mark it on today&apos;s check-in? Your browser may ask you to allow location.</span>
          <span className="flex gap-2">
            <Button size="sm" disabled={pending} onClick={go}>
              {pending ? "Getting your location…" : "Yes, mark location"}
            </Button>
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => setAsk(false)}>
              Cancel
            </Button>
          </span>
        </span>
      )}
      {msg && <span role="alert" className="mt-1 max-w-xs text-2xs text-danger">{msg}</span>}
    </span>
  );
}
