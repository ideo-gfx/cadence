"use client";

import { useActionState, useState, useTransition } from "react";
import { Badge, Button, Checkbox, Field, Input, Notice, Select } from "@/components/ui";
import { LEAVE_TYPES, formatDays, leaveStateLabel, leaveTypeLabel, type LeaveState, type LeaveType } from "@/lib/leave";
import { formatDay } from "@/lib/workday";
import {
  addHoliday,
  cancelLeave,
  removeHoliday,
  requestLeave,
  reviewLeave,
  updatePolicy,
  type ActionState,
} from "./actions";

function Status({ state }: { state: ActionState }) {
  if (!state) return null;
  return <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice>;
}

export type LeaveRow = {
  id: string;
  person?: string;
  subtitle?: string;
  type: LeaveType;
  startsOn: string;
  endsOn: string;
  halfDay: boolean;
  days: number;
  reason: string;
  state: LeaveState;
  reviewNote: string;
  canCancel?: boolean;
};

const stateTone: Record<LeaveState, "neutral" | "primary" | "secondary" | "success"> = {
  pending: "secondary",
  approved: "success",
  declined: "primary",
  cancelled: "neutral",
};

export function dateRange(r: Pick<LeaveRow, "startsOn" | "endsOn" | "halfDay">) {
  if (r.startsOn === r.endsOn) return `${formatDay(r.startsOn)}${r.halfDay ? " (half day)" : ""}`;
  return `${formatDay(r.startsOn)} to ${formatDay(r.endsOn)}`;
}

export function RequestLeaveForm({ today }: { today: string }) {
  const [state, action, pending] = useActionState(requestLeave, null);
  const [half, setHalf] = useState(false);
  const [starts, setStarts] = useState(today);
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[10rem_10rem_10rem]">
        <Field label="Type">
          <Select name="leave_type" defaultValue="casual">
            {LEAVE_TYPES.map((t) => (
              <option key={t} value={t}>
                {leaveTypeLabel[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="From">
          <Input name="starts_on" type="date" required value={starts} onChange={(e) => setStarts(e.target.value)} />
        </Field>
        {!half && (
          <Field label="Until">
            <Input name="ends_on" type="date" min={starts} defaultValue={starts} key={starts} />
          </Field>
        )}
      </div>
      <Checkbox name="half_day" checked={half} onChange={(e) => setHalf(e.target.checked)} label="Half day" />
      <Field label="Reason (optional)">
        <Input name="reason" placeholder="Anything your manager should know" />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending}>{pending ? "Sending…" : "Request leave"}</Button>
        <Status state={state} />
      </div>
    </form>
  );
}

function Summary({ row }: { row: LeaveRow }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {row.person && <span className="text-md font-medium text-fg">{row.person}</span>}
      {row.subtitle && <span className="text-xs text-muted">{row.subtitle}</span>}
      <span className="text-sm text-fg">{leaveTypeLabel[row.type]} leave</span>
      <span className="text-sm text-fg-secondary">{dateRange(row)}</span>
      <span className="text-sm text-muted">{formatDays(row.days)}</span>
      <Badge tone={stateTone[row.state]} className="sm:ml-auto">
        {leaveStateLabel[row.state]}
      </Badge>
    </div>
  );
}

/** One of my own requests, with Cancel where allowed. */
export function MyLeaveRow({ row }: { row: LeaveRow }) {
  const [result, setResult] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <Summary row={row} />
      {row.reason && <p className="text-sm text-fg-secondary">{row.reason}</p>}
      {row.state === "declined" && row.reviewNote && (
        <p className="text-sm text-fg-secondary">
          <span className="text-muted">Declined: </span>
          {row.reviewNote}
        </p>
      )}
      {row.canCancel && (
        <div className="flex items-center gap-3">
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => setResult(await cancelLeave(row.id)))}>
            {pending ? "Cancelling…" : "Cancel request"}
          </Button>
          <Status state={result} />
        </div>
      )}
    </div>
  );
}

/** A request waiting for me to approve or decline. */
export function ReviewLeaveRow({ row }: { row: LeaveRow }) {
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [result, setResult] = useState<ActionState>(null);
  const [decided, setDecided] = useState<"approved" | "declined" | null>(null);
  const [pending, start] = useTransition();

  const act = (approve: boolean) =>
    start(async () => {
      // Show the outcome straight away; undo it if the server says no.
      setDecided(approve ? "approved" : "declined");
      const res = await reviewLeave(row.id, approve, note);
      setResult(res);
      if (!res?.ok) setDecided(null);
    });

  return (
    <div className="space-y-3">
      <Summary row={{ ...row, state: decided ?? row.state }} />
      {row.reason && <p className="text-sm text-fg-secondary">{row.reason}</p>}
      {!decided &&
        (declining ? (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              act(false);
            }}
          >
            <div className="min-w-0 flex-1 basis-64">
              <Input autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why are you declining it?" aria-label="Reason" />
            </div>
            <Button size="sm" disabled={pending || !note.trim()}>
              Decline
            </Button>
            <Button size="sm" variant="ghost" type="button" onClick={() => setDeclining(false)}>
              Cancel
            </Button>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={pending} onClick={() => act(true)}>
              Approve
            </Button>
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => setDeclining(true)}>
              Decline
            </Button>
          </div>
        ))}
      {result && !result.ok && <Status state={result} />}
    </div>
  );
}

export function HolidayForm() {
  const [state, action, pending] = useActionState(addHoliday, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <Field label="Date">
        <Input name="holiday_date" type="date" required />
      </Field>
      <Field label="Name" className="min-w-0 flex-1 basis-48">
        <Input name="name" required placeholder="e.g. Diwali" />
      </Field>
      <Button disabled={pending}>{pending ? "Adding…" : "Add holiday"}</Button>
      <Status state={state} />
    </form>
  );
}

export function RemoveHolidayButton({ date }: { date: string }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionState>(null);
  return (
    <span className="flex items-center gap-2">
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => setResult(await removeHoliday(date)))}>
        {pending ? "Removing…" : "Remove"}
      </Button>
      {result && !result.ok && <Status state={result} />}
    </span>
  );
}

export function PolicyForm({ policy }: { policy: Record<LeaveType, number | null> }) {
  const [state, action, pending] = useActionState(updatePolicy, null);
  return (
    <form action={action} className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {LEAVE_TYPES.map((t) => (
          <Field key={t} label={`${leaveTypeLabel[t]} (days a year)`}>
            <Input
              name={t}
              type="number"
              min={0}
              max={365}
              step={0.5}
              defaultValue={policy[t] ?? ""}
              placeholder="No limit"
            />
          </Field>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="secondary" disabled={pending}>
          {pending ? "Saving…" : "Save allowances"}
        </Button>
        <Status state={state} />
      </div>
    </form>
  );
}
