"use client";

import { useOptimistic, useState, useTransition } from "react";
import { TaskList, type TaskView } from "@/components/TaskList";
import { FlaggedTasks } from "@/components/FlaggedTasks";
import { Badge, Button, Card, Checkbox, Input, Notice, cx } from "@/components/ui";
import {
  dayStateLabel,
  dayStatusLabel,
  expectedHours,
  formatHours,
  isDayOff,
  type DayState,
  type DayStatus,
  WORKDAY_HOURS,
} from "@/lib/workday";
import { approveDays, reopenDay, returnDay, type ReviewResult } from "./actions";

export type WeekDay = {
  date: string;
  label: string;
  hours: number;
  state: DayState | null;
  status: DayStatus | null;
};

export type PersonDay = {
  personId: string;
  name: string;
  email: string;
  role: "employee" | "manager" | "executive";
  /** The last eight days, oldest first, for the hours strip. */
  week: WeekDay[];
  /** e.g. "Reports to Asha", for skip-level people and teams you're covering. */
  subtitle?: string;
  /** Shown in the review queue, where days from different dates sit together. */
  dateLabel?: string;
  canApprove: boolean;
  day: {
    id: string;
    /** You approved it; HR or an admin gives the final approval. */
    withHr?: boolean;
    status: DayStatus;
    note: string;
    state: DayState;
    reviewNote: string;
    reviewTasks: { description: string; note: string }[];
    /** What project leads said about the tasks on their projects. */
    projectReviews: { project: string; status: "ok" | "flagged"; note: string }[];
    tasks: (TaskView & { id: string })[];
  } | null;
};

const stateTone: Record<DayState, "neutral" | "primary" | "secondary" | "success"> = {
  draft: "neutral",
  submitted: "secondary",
  returned: "primary",
  approved: "success",
};

export function TeamDay({
  rows,
  isAdmin,
  mode = "day",
}: {
  rows: PersonDay[];
  isAdmin: boolean;
  mode?: "day" | "queue";
}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ReviewResult | null>(null);
  // Approved days show as approved the moment you click, while the server catches up.
  const [approvedNow, markApproved] = useOptimistic(new Set<string>(), (set, ids: string[]) => new Set([...set, ...ids]));
  rows = rows.map((r) =>
    r.day && r.day.state === "submitted" && approvedNow.has(r.day.id) ? { ...r, day: { ...r.day, state: "approved" } } : r,
  );

  const waiting = rows.filter((r) => r.canApprove && r.day?.state === "submitted");
  const notIn = rows.filter((r) => !r.day || r.day.state === "draft");
  const approved = rows.filter((r) => r.day?.state === "approved").length;

  const approveAll = () =>
    startTransition(async () => {
      const ids = waiting.map((r) => r.day!.id);
      markApproved(ids);
      setResult(await approveDays(ids));
    });

  return (
    <div className="space-y-6">
      <Card className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
        <span className="text-sm text-fg">
          <strong className="font-semibold">{waiting.length}</strong> waiting
        </span>
        {mode === "day" && (
          <>
            <span className="text-sm text-fg-secondary">{approved} approved</span>
            <span className="text-sm text-fg-secondary">{notIn.length} not submitted</span>
          </>
        )}
        <div className="flex items-center gap-3 sm:ml-auto">
          {result && <Notice tone={result.ok ? "success" : "danger"}>{result.message}</Notice>}
          <Button size="sm" disabled={pending || waiting.length === 0} onClick={approveAll}>
            {pending ? "Approving…" : waiting.length ? `Approve all (${waiting.length})` : "Approve all"}
          </Button>
        </div>
      </Card>

      <div className={cx(GRID, "hidden px-4 text-2xs font-medium uppercase tracking-wide text-muted lg:grid")} aria-hidden>
        <span>Person</span>
        <span>Day</span>
        <span>Tasks</span>
        <span>Projects</span>
        <span className="text-right">Hours</span>
        <span>Last 8 days</span>
      </div>

      <ul className="space-y-4 lg:!mt-3">
        {rows.map((r) => (
          <li key={r.day?.id ?? r.personId}>
            <PersonCard row={r} isAdmin={isAdmin} onApprove={markApproved} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function PersonCard({
  row,
  isAdmin,
  onApprove,
}: {
  row: PersonDay;
  isAdmin: boolean;
  onApprove: (ids: string[]) => void;
}) {
  const { day } = row;
  const [mode, setMode] = useState<"idle" | "return" | "reopen">("idle");
  const [reason, setReason] = useState("");
  // Task id -> note, for the tasks the reviewer flags when sending back.
  const [flags, setFlags] = useState<Record<string, string>>({});
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [pending, startTransition] = useTransition();

  if (!day || day.state === "draft") {
    return (
      <Card className={cx(GRID, "grid p-4")}>
        <Who row={row} />
        <span className="text-sm text-muted">{day ? "Drafting, not submitted" : "Not submitted"}</span>
        <Stat label="Tasks" value={day ? String(day.tasks.length) : "—"} />
        <Stat label="Projects" value="—" />
        <Stat label="Hours" value={day ? formatHours(day.tasks.reduce((s, t) => s + t.hours, 0)) : "—"} right />
        <WeekBars week={row.week} />
      </Card>
    );
  }

  const total = day.tasks.reduce((s, t) => s + t.hours, 0);
  const expected = expectedHours(day.status);
  const low = !isDayOff(day.status) && total < expected;
  const blocked = day.tasks.filter((t) => t.status === "blocked").length;
  const projects = [...new Set(day.tasks.map((t) => t.project).filter(Boolean))];
  const canReview = row.canApprove && day.state === "submitted";
  const canReopen = isAdmin && day.state === "approved";

  const act = (fn: () => Promise<ReviewResult>) =>
    startTransition(async () => {
      const res = await fn();
      setResult(res);
      if (res.ok) {
        setMode("idle");
        setReason("");
        setFlags({});
      }
    });

  return (
    <Card className={cx("overflow-hidden", day.state === "submitted" && row.canApprove && "border-secondary/40")}>
      <div className={cx(GRID, "grid p-4")}>
        <Who row={row} />
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={stateTone[day.state]}>{day.withHr ? "Waiting for HR" : dayStateLabel[day.state]}</Badge>
          <span className="text-sm text-fg-secondary">{dayStatusLabel[day.status]}</span>
        </div>
        <Stat
          label="Tasks"
          value={
            <>
              {day.tasks.length}
              {blocked > 0 && <span className="ml-2 text-xs font-normal text-danger">{blocked} blocked</span>}
            </>
          }
        />
        <Stat label="Projects" value={projects.length ? projects.join(", ") : "—"} />
        <Stat
          label="Hours"
          right
          value={
            isDayOff(day.status) ? (
              "—"
            ) : (
              <span className={low ? "text-warning" : undefined}>
                {formatHours(total)}
                {low && <span className="font-normal text-muted"> of {formatHours(expected)}</span>}
              </span>
            )
          }
        />
        <WeekBars week={row.week} />
      </div>

      {day.tasks.length > 0 && mode !== "return" && (
        <div className="border-t border-line-subtle">
          <TaskList tasks={day.tasks} />
        </div>
      )}
      {day.tasks.length > 0 && mode === "return" && (
        <div className="border-t border-line-subtle">
          <p className="px-4 pt-3 text-xs text-muted">Tick the tasks that need changing, and say what to fix.</p>
          <ol className="divide-y divide-line-subtle">
            {day.tasks.map((t) => {
              const flagged = t.id in flags;
              return (
                <li key={t.id} className={cx("space-y-2 px-4 py-3", flagged && "bg-primary-light/50")}>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <Checkbox
                      checked={flagged}
                      onChange={(e) =>
                        setFlags((f) => {
                          const next = { ...f };
                          if (e.target.checked) next[t.id] = "";
                          else delete next[t.id];
                          return next;
                        })
                      }
                      label={<span className="text-sm text-fg">{t.description}</span>}
                      className="min-w-0 flex-1"
                    />
                    {t.project && <span className="text-xs text-muted">{t.project}</span>}
                    <span className="text-sm font-medium text-fg">{formatHours(t.hours)}</span>
                  </div>
                  {flagged && (
                    <Input
                      value={flags[t.id]}
                      onChange={(e) => setFlags((f) => ({ ...f, [t.id]: e.target.value }))}
                      placeholder="What should change on this task? (optional)"
                      aria-label={`Note on ${t.description}`}
                    />
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
      {day.projectReviews.length > 0 && (
        <ul className="space-y-1 border-t border-line-subtle px-4 py-3">
          {day.projectReviews.map((pr) => (
            <li key={pr.project} className="flex flex-wrap items-baseline gap-2 text-sm">
              <Badge tone={pr.status === "ok" ? "success" : "primary"}>
                {pr.status === "ok" ? "Lead OK" : "Lead flagged"}
              </Badge>
              <span className="font-medium text-fg">{pr.project}</span>
              {pr.note && <span className="text-fg-secondary">{pr.note}</span>}
            </li>
          ))}
        </ul>
      )}
      {day.note && (
        <p className="border-t border-line-subtle px-4 py-3 text-sm text-fg-secondary">
          <span className="text-muted">Note: </span>
          {day.note}
        </p>
      )}
      {day.state === "returned" && day.reviewNote && (
        <p className="border-t border-line-subtle px-4 py-3 text-sm text-fg-secondary">
          <span className="text-muted">Sent back: </span>
          {day.reviewNote}
        </p>
      )}
      {day.state === "returned" && day.reviewTasks.length > 0 && <FlaggedTasks tasks={day.reviewTasks} />}

      {(canReview || canReopen) && (
        <div className="space-y-3 border-t border-line-subtle bg-subtle/60 p-4">
          {mode === "idle" ? (
            <div className="flex flex-wrap items-center gap-2">
              {canReview && (
                <>
                  <Button size="sm" disabled={pending} onClick={() =>
                      act(() => {
                        onApprove([day.id]);
                        return approveDays([day.id]);
                      })
                    }>
                    {pending ? "Saving…" : "Approve"}
                  </Button>
                  <Button size="sm" variant="secondary" disabled={pending} onClick={() => setMode("return")}>
                    Send back
                  </Button>
                </>
              )}
              {canReopen && (
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => setMode("reopen")}>
                  Reopen for changes
                </Button>
              )}
              {result && <Notice tone={result.ok ? "success" : "danger"}>{result.message}</Notice>}
            </div>
          ) : (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                act(() =>
                  mode === "return"
                    ? returnDay(
                        day.id,
                        reason,
                        Object.entries(flags).map(([taskId, note]) => ({ taskId, note })),
                      )
                    : reopenDay(day.id, reason),
                );
              }}
            >
              <div className="min-w-0 flex-1 basis-64">
                <Input
                  autoFocus
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={mode === "return" ? "Why are you sending it back?" : "Why reopen it?"}
                  aria-label="Reason"
                />
              </div>
              <Button size="sm" disabled={pending || !reason.trim()}>
                {pending ? "Sending…" : mode === "return" ? "Send back" : "Reopen"}
              </Button>
              <Button size="sm" variant="ghost" type="button" onClick={() => setMode("idle")}>
                Cancel
              </Button>
              {result && !result.ok && <Notice tone="danger">{result.message}</Notice>}
            </form>
          )}
        </div>
      )}
    </Card>
  );
}

/** Shared columns for the heading row and each person, on wide screens. */
const GRID =
  "grid-cols-2 items-center gap-x-6 gap-y-3 lg:grid-cols-[minmax(13rem,1.3fr)_minmax(10rem,1fr)_6rem_minmax(10rem,1.5fr)_7rem_minmax(11rem,auto)]";

function Who({ row }: { row: PersonDay }) {
  return (
    <div className="col-span-2 min-w-0 lg:col-span-1">
      <div className="flex flex-wrap items-baseline gap-x-2">
        {row.dateLabel && <span className="text-sm font-medium text-secondary">{row.dateLabel}</span>}
        <span className="truncate text-md font-medium text-fg">{row.name}</span>
      </div>
      <p className="truncate text-xs text-muted">{row.subtitle ?? row.email}</p>
    </div>
  );
}

function Stat({ label, value, right }: { label: string; value: React.ReactNode; right?: boolean }) {
  return (
    <div className={cx("min-w-0 text-sm font-medium text-fg", right && "lg:text-right")}>
      <span className="mr-1.5 text-xs font-normal text-muted lg:hidden">{label}</span>
      <span className="break-words">{value}</span>
    </div>
  );
}

const barTone: Record<DayState, string> = {
  draft: "bg-line",
  submitted: "bg-secondary",
  returned: "bg-primary",
  approved: "bg-success",
};

/** Hours logged on each of the last eight days, coloured by where the day is in review. */
function WeekBars({ week }: { week: WeekDay[] }) {
  const max = Math.max(WORKDAY_HOURS, ...week.map((w) => w.hours));
  return (
    <div className="col-span-2 flex items-end gap-1 lg:col-span-1" aria-label="Hours over the last 8 days">
      {week.map((w) => {
        const off = !!w.status && isDayOff(w.status);
        const tip = `${w.label}: ${
          off ? dayStatusLabel[w.status!] : w.state ? `${formatHours(w.hours)}, ${dayStateLabel[w.state].toLowerCase()}` : "nothing logged"
        }`;
        return (
          <div key={w.date} title={tip} className="flex w-5 flex-col items-center gap-1">
            <div className="flex h-8 w-full items-end overflow-hidden rounded-sm bg-subtle">
              {w.state && !off && (
                <div
                  className={cx("w-full rounded-sm", barTone[w.state])}
                  style={{ height: `${Math.max(8, Math.min(100, (w.hours / max) * 100))}%` }}
                />
              )}
              {off && <div className="h-full w-full bg-line-subtle" />}
            </div>
            <span className="text-[10px] leading-none text-muted">{w.label.slice(0, 1)}</span>
          </div>
        );
      })}
    </div>
  );
}
