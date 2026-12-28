"use client";

import { useActionState, useState, useTransition } from "react";
import { Badge, Button, Checkbox, Field, Input, Notice, Select, DateField } from "@/components/ui";
import { LEAVE_TYPES, dateRange, formatDays, leaveStateLabel, leaveTypeLabel, type LeaveState, type LeaveType } from "@/lib/leave";
import {
  addHoliday,
  cancelLeave,
  hrAdjustLeave,
  hrCancelLeave,
  hrCarryForward,
  hrDecideLeave,
  hrRecordLeave,
  removeHoliday,
  sendPolicyMail,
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
  /** Manager approved; HR's final approval is next. */
  withHr?: boolean;
  reviewNote: string;
  canCancel?: boolean;
};

const stateTone: Record<LeaveState, "neutral" | "primary" | "secondary" | "success"> = {
  pending: "secondary",
  approved: "success",
  declined: "primary",
  cancelled: "neutral",
};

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
          <DateField name="starts_on" required min={`${today.slice(0, 7)}-01`} value={starts} onChange={(e) => setStarts(e.target.value)} />
        </Field>
        {!half && (
          <Field label="Until">
            <DateField name="ends_on" min={starts} defaultValue={starts} key={starts} />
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
        {row.withHr ? "Waiting for HR" : leaveStateLabel[row.state]}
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
        <DateField name="holiday_date" required />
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

export function PolicyForm({
  policy,
  caps,
}: {
  policy: Record<LeaveType, number | null>;
  /** Carry-forward caps, once migration 0011 has run. */
  caps?: Record<LeaveType, number | null>;
}) {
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
      {caps && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {LEAVE_TYPES.map((t) => (
            <Field key={t} label={`${leaveTypeLabel[t]} carry-forward cap`}>
              <Input
                name={`${t}_carry`}
                type="number"
                min={0}
                max={365}
                step={0.5}
                defaultValue={caps[t] ?? ""}
                placeholder="Doesn't carry"
              />
            </Field>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="secondary" disabled={pending}>
          {pending ? "Saving…" : "Save allowances"}
        </Button>
        <Status state={state} />
      </div>
    </form>
  );
}

type PersonOption = { id: string; name: string };

function PersonSelect({ people }: { people: PersonOption[] }) {
  return (
    <Select name="user_id" defaultValue="" required>
      <option value="" disabled>
        Pick a person
      </option>
      {people.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </Select>
  );
}

/** HR: record leave someone already took or phoned in. It's approved straight away. */
export function HrRecordLeaveForm({ people, today }: { people: PersonOption[]; today: string }) {
  const [state, action, pending] = useActionState(hrRecordLeave, null);
  const [half, setHalf] = useState(false);
  const [starts, setStarts] = useState(today);
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_9rem_10rem_10rem]">
        <Field label="Person">
          <PersonSelect people={people} />
        </Field>
        <Field label="Type">
          <Select name="leave_type" defaultValue="sick">
            {LEAVE_TYPES.map((t) => (
              <option key={t} value={t}>
                {leaveTypeLabel[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="From">
          <DateField name="starts_on" required value={starts} onChange={(e) => setStarts(e.target.value)} />
        </Field>
        <Field label="To">
          <DateField name="ends_on" disabled={half} min={starts} defaultValue={today} />
        </Field>
      </div>
      <Checkbox name="half_day" label="Half day" checked={half} onChange={(e) => setHalf(e.target.checked)} />
      <Field label="Note for the record">
        <Input name="reason" required placeholder="e.g. Called in sick, told HR by phone" />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" disabled={pending}>
          {pending ? "Recording…" : "Record leave"}
        </Button>
        <Status state={state} />
      </div>
    </form>
  );
}

/** HR: add or take away days, such as an opening balance or a correction. */
export function HrAdjustForm({ people, years }: { people: PersonOption[]; years: { value: number; label: string }[] }) {
  const [state, action, pending] = useActionState(hrAdjustLeave, null);
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_9rem_8rem_10rem]">
        <Field label="Person">
          <PersonSelect people={people} />
        </Field>
        <Field label="Type">
          <Select name="leave_type" defaultValue="earned">
            {LEAVE_TYPES.map((t) => (
              <option key={t} value={t}>
                {leaveTypeLabel[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Days" hint="Minus to take away">
          <Input name="days" type="number" step={0.5} required placeholder="e.g. 3 or -1" />
        </Field>
        <Field label="Leave year">
          <Select name="leave_year" defaultValue={String(years[0]?.value)}>
            {years.map((y) => (
              <option key={y.value} value={y.value}>
                {y.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <Field label="Kind">
          <Select name="kind" defaultValue="opening">
            <option value="opening">Opening balance</option>
            <option value="correction">Correction</option>
            <option value="encashment">Encashed</option>
          </Select>
        </Field>
        <Field label="Reason">
          <Input name="reason" required placeholder="e.g. Balance carried over from the old worksheet" />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="secondary" disabled={pending}>
          {pending ? "Saving…" : "Adjust balance"}
        </Button>
        <Status state={state} />
      </div>
    </form>
  );
}

export function CarryForwardButton({ toYear, label }: { toYear: number; label: string }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionState>(null);
  return (
    <span className="flex flex-wrap items-center gap-3">
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => start(async () => setResult(await hrCarryForward(toYear)))}>
        {pending ? "Carrying forward…" : label}
      </Button>
      <Status state={result} />
    </span>
  );
}

/** HR: anyone's request, with approve or decline (waiting) and cancel, each with a note. */
export function HrLeaveRow({ row, canDecide, canCancel }: { row: LeaveRow; canDecide: boolean; canCancel: boolean }) {
  const [mode, setMode] = useState<"approve" | "decline" | "cancel" | null>(null);
  const [note, setNote] = useState("");
  const [result, setResult] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  const submit = () =>
    start(async () => {
      const res =
        mode === "cancel" ? await hrCancelLeave(row.id, note) : await hrDecideLeave(row.id, mode === "approve", note);
      setResult(res);
      if (res?.ok) setMode(null);
    });
  return (
    <div className="space-y-2">
      <Summary row={row} />
      {row.reason && <p className="text-sm text-fg-secondary">{row.reason}</p>}
      {row.reviewNote && row.state !== "pending" && (
        <p className="text-xs text-muted">Note: {row.reviewNote}</p>
      )}
      {mode ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="min-w-0 flex-1 basis-64">
            <Input
              autoFocus
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={mode === "cancel" ? "Why is it being cancelled?" : "Note for the record"}
              aria-label="Note"
            />
          </div>
          <Button size="sm" disabled={pending || !note.trim()}>
            {mode === "approve" ? "Approve" : mode === "decline" ? "Decline" : "Cancel leave"}
          </Button>
          <Button size="sm" variant="ghost" type="button" onClick={() => setMode(null)}>
            Back
          </Button>
        </form>
      ) : (
        (canDecide || canCancel) &&
        !result?.ok && (
          <div className="flex flex-wrap items-center gap-2">
            {canDecide && (
              <>
                <Button size="sm" variant="secondary" onClick={() => setMode("approve")}>
                  Approve as HR
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setMode("decline")}>
                  Decline
                </Button>
              </>
            )}
            {canCancel && (
              <Button size="sm" variant="ghost" onClick={() => setMode("cancel")}>
                Cancel leave
              </Button>
            )}
          </div>
        )
      )}
      <Status state={result} />
    </div>
  );
}

/** Asks once more before mailing everyone. */
export function PolicyMailButton() {
  const [sure, setSure] = useState(false);
  const [result, setResult] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
      {sure ? (
        <>
          <Button size="sm" disabled={pending} onClick={() => start(async () => { setResult(await sendPolicyMail()); setSure(false); })}>
            {pending ? "Sending…" : "Yes, send to everyone"}
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setSure(false)}>Cancel</Button>
        </>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => setSure(true)}>Send leave policy mail</Button>
      )}
      <Status state={result} />
    </div>
  );
}
