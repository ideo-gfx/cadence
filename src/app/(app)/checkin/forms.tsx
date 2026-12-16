"use client";

import { useActionState, useState, useTransition } from "react";
import { Button, Field, Input, Notice, Select, DateField, TimeField } from "@/components/ui";
import {
  cancelRegularisation,
  checkIn,
  checkOut,
  decideRegularisation,
  requestRegularisation,
  saveOffice,
  type ActionState,
  type Result,
} from "./actions";

/** Check in / check out. Asks the browser for the location once, at check-in. */
export function CheckInButton({ checkedIn, checkedOut, offReason, dateLabel, onLeave = false }: { checkedIn: boolean; checkedOut: boolean; offReason: string | null; dateLabel: string; onLeave?: boolean }) {
  const [ask, setAsk] = useState(false);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Result | null>(null);
  const [hint, setHint] = useState("");

  const run = (p: Promise<Result>) =>
    start(async () => setMsg(await p));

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
      const outcome = await new Promise<Parameters<typeof checkIn>[0]>((resolve) =>
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy, location: "ok" }),
          (err) => {
            if (err.code === err.PERMISSION_DENIED)
              setHint("Location is blocked. To turn it on, tap the lock icon in the address bar, set Location to Allow, then reload. Your manager will see that location wasn't shared.");
            resolve({ location: err.code === err.PERMISSION_DENIED ? "denied" : "unavailable" });
          },
          { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
        ),
      );
      setMsg(await checkIn(outcome));
    });
  };

  if (checkedOut) return <p className="text-sm text-muted">Done for today.</p>;
  if (onLeave)
    return (
      <div className="flex flex-col items-end gap-2">
        <Button disabled>{checkedIn ? "Check out" : "Check in"}</Button>
        <p className="max-w-xs text-right text-sm text-muted">You&apos;re on approved leave today, so check-in and check-out are switched off.</p>
      </div>
    );
  return (
    <div className="flex flex-col items-end gap-2">
      <Button disabled={pending} onClick={checkedIn ? () => run(checkOut()) : () => doCheckIn()}>
        {pending ? (checkedIn ? "Checking out…" : "Getting your location…") : checkedIn ? "Check out" : "Check in"}
      </Button>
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
      {msg && !msg.ok && <Notice tone="danger">{msg.message}</Notice>}
      {hint && <Notice className="max-w-xs text-right">{hint}</Notice>}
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
