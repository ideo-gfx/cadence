"use client";

import { useState, useTransition } from "react";
import { Badge, Button, Card, Eyebrow, Field, Input, Notice, Select, cx } from "@/components/ui";
import {
  dayStateLabel,
  dayStatusLabel,
  expectedHours,
  formatHours,
  isDayOff,
  taskStatusLabel,
  type DayState,
  type DayStatus,
  type TaskStatus,
} from "@/lib/workday";
import { FlaggedTasks } from "@/components/FlaggedTasks";
import { TaskList } from "@/components/TaskList";
import { saveDay, type SaveResult, type TaskInput } from "./actions";

export type Project = { id: string; name: string };
export type SavedDay = {
  status: DayStatus;
  note: string;
  state: DayState;
  /** The manager approved it; HR gives the final approval. */
  reviewNote: string;
  reviewTasks: { description: string; note: string }[];
  tasks: TaskInput[];
};

const emptyTask = (): TaskInput => ({
  description: "",
  project_id: "",
  project_other: "",
  hours: "",
  status: "done",
  blocker: "",
});

const stateTone: Record<DayState, "neutral" | "primary" | "secondary" | "success"> = {
  draft: "neutral",
  submitted: "secondary",
  returned: "primary",
  approved: "success",
};

type Group = { project_id: string; project_other: string; tasks: TaskInput[] };

/** Group saved tasks by project, in order of first appearance. */
function groupTasks(tasks: TaskInput[]): Group[] {
  const out: Group[] = [];
  for (const t of tasks) {
    let g = out.find((x) => x.project_id === t.project_id && x.project_other === t.project_other);
    if (!g) {
      g = { project_id: t.project_id, project_other: t.project_other, tasks: [] };
      out.push(g);
    }
    g.tasks.push(t);
  }
  return out;
}

const totalOf = (tasks: TaskInput[]) => tasks.reduce((sum, t) => sum + (Number(t.hours) || 0), 0);

export function DayForm({
  date,
  saved,
  editable,
  projects,
  managerName,
  offReason,
  suggestedStatus,
  dateLabel,
  halfLeave = false,
}: {
  date: string;
  saved: SavedDay | null;
  editable: boolean;
  projects: Project[];
  managerName: string | null;
  /** Set when the date is a week off or holiday. */
  offReason: string | null;
  suggestedStatus?: DayStatus | null;
  dateLabel: string;
  /** Half-day leave on this date (approved or waiting). */
  halfLeave?: boolean;
}) {
  const [status, setStatus] = useState<DayStatus>(saved?.status ?? suggestedStatus ?? (offReason ? "holiday" : "working"));
  const [offAsk, setOffAsk] = useState<{ submit: boolean } | null>(null);
  const [note, setNote] = useState(saved?.note ?? "");
  const [groups, setGroups] = useState<Group[]>(() => groupTasks(saved?.tasks.length ? saved.tasks : [emptyTask()]));
  const tasks = groups.flatMap((g) => g.tasks.map((t) => ({ ...t, project_id: g.project_id, project_other: g.project_other })));
  const [result, setResult] = useState<SaveResult | null>(null);
  const [pending, startTransition] = useTransition();
  const [confirmLow, setConfirmLow] = useState(false);

  const dayOff = isDayOff(status);
  const total = totalOf(tasks);
  const expected = expectedHours(status);
  const lowHours = !dayOff && total < expected;
  const halfCap = halfLeave || status === "half_day_leave" ? expectedHours("half_day_leave") : null;
  const overHalf = !dayOff && halfCap !== null && total > halfCap;
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name;

  if (!editable) return <ReadOnlyDay saved={saved} projectName={projectName} managerName={managerName} />;

  const patchGroup = (gi: number, patch: Partial<Group>) =>
    setGroups((gs) => gs.map((g, j) => (j === gi ? { ...g, ...patch } : g)));
  const patchTask = (gi: number, ti: number, patch: Partial<TaskInput>) =>
    setGroups((gs) =>
      gs.map((g, j) => (j === gi ? { ...g, tasks: g.tasks.map((t, k) => (k === ti ? { ...t, ...patch } : t)) } : g)),
    );
  const addTask = (gi: number) =>
    setGroups((gs) => gs.map((g, j) => (j === gi ? { ...g, tasks: [...g.tasks, emptyTask()] } : g)));
  const removeTask = (gi: number, ti: number) =>
    setGroups((gs) =>
      gs
        .map((g, j) => (j === gi ? { ...g, tasks: g.tasks.filter((_, k) => k !== ti) } : g))
        .filter((g) => g.tasks.length > 0),
    );

  const workingOnOff = !!offReason && !dayOff;
  // A week off or holiday left as a day off: nothing to fill or submit, it is marked on its own.
  const autoOff = !!offReason && status === "holiday";

  function save(submit: boolean, dateConfirmed = false) {
    // Working on a week off or holiday: confirm the date first, for drafts and submits.
    if (workingOnOff && !dateConfirmed) {
      setOffAsk({ submit });
      return;
    }
    if (submit && lowHours && !confirmLow) {
      setConfirmLow(true);
      return;
    }
    setConfirmLow(false);
    setOffAsk(null);
    startTransition(async () => {
      const res = await saveDay({ date, status, note, tasks, submit });
      setResult(res);
    });
  }

  return (
    <div className="space-y-6">
      {saved?.state === "returned" && (
        <Card className="border-primary/40 bg-primary-light p-4">
          <p className="text-sm font-medium text-fg">This day was sent back for changes</p>
          {saved.reviewNote && <p className="mt-1 text-sm text-fg-secondary">{saved.reviewNote}</p>}
          {saved.reviewTasks.length > 0 && <FlaggedTasks tasks={saved.reviewTasks} bare />}
        </Card>
      )}

      <div
        className={cx(
          "rounded-xl border p-5 shadow-meld-sm",
          autoOff ? "border-danger/40 bg-danger/[0.16]" : "border-line-subtle bg-surface",
        )}
      >
        <div className="grid gap-4 sm:grid-cols-[minmax(0,14rem)_1fr] sm:items-end">
          <Field label="Day status">
            <Select value={status} onChange={(e) => setStatus(e.target.value as DayStatus)}>
              {(Object.keys(dayStatusLabel) as DayStatus[]).map((s) => (
                <option key={s} value={s}>
                  {dayStatusLabel[s]}
                </option>
              ))}
            </Select>
          </Field>
          <p className="text-sm text-fg-secondary">
            {autoOff
              ? `${offReason}. No need to submit: it is marked as a day off automatically. If you worked on this day, change the status to Working or Work from home and fill in your timesheet.`
              : dayOff
              ? "No tasks needed. Submit so your manager knows."
              : status === "half_day_leave"
                ? `Log the half you worked (about ${formatHours(expected)}).`
                : `A full day is about ${formatHours(expected)}.`}
            {!saved && suggestedStatus && status === suggestedStatus && " Filled in from your check-in and leave."}
          </p>
        </div>
      </div>

      {!dayOff && (
        <section>
          <div className="flex items-baseline justify-between">
            <Eyebrow>Tasks</Eyebrow>
            <span
              className={cx("text-sm font-medium", overHalf ? "text-danger" : total === 0 ? "text-muted" : lowHours ? "text-warning" : "text-success")}
            >
              {formatHours(total)} of {formatHours(expected)}{total >= expected && total > 0 ? " ✓" : ""}
            </span>
          </div>
          {overHalf && (
            <p role="alert" className="mt-2 text-xs font-medium text-danger">
              You&apos;re on half-day leave, so you can log at most {formatHours(halfCap!)}. You&apos;ve logged {formatHours(total)}, which is {formatHours(total - halfCap!)} more. Remove the extra hours to submit.
            </p>
          )}
          <div className="mt-3 space-y-3">
            {groups.map((g, gi) => {
              const offset = groups.slice(0, gi).reduce((n, x) => n + x.tasks.length, 0);
              const subtotal = totalOf(g.tasks);
              return (
                <Card key={gi} className="p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="w-full sm:w-60">
                      <Select
                        value={g.project_id}
                        onChange={(e) => patchGroup(gi, { project_id: e.target.value })}
                        aria-label={`Project ${gi + 1}`}
                      >
                        <option value="">No project</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                        <option value="other">Other…</option>
                      </Select>
                    </div>
                    {subtotal > 0 && <Badge tone="neutral">{formatHours(subtotal)}</Badge>}
                    {groups.length > 1 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        type="button"
                        className="ml-auto"
                        onClick={() => setGroups((gs) => gs.filter((_, j) => j !== gi))}
                      >
                        Remove project
                      </Button>
                    )}
                  </div>
                  {g.project_id === "other" && (
                    <Input
                      className="mt-3"
                      value={g.project_other}
                      onChange={(e) => patchGroup(gi, { project_other: e.target.value })}
                      placeholder="Project or client name"
                      aria-label={`Project ${gi + 1} name`}
                    />
                  )}
                  <ol className="mt-3 space-y-3">
                    {g.tasks.map((t, ti) => (
                      <TaskRow
                        key={ti}
                        n={offset + ti + 1}
                        task={t}
                        error={result?.errors?.[offset + ti]}
                        onChange={(patch) => patchTask(gi, ti, patch)}
                        onRemove={tasks.length > 1 ? () => removeTask(gi, ti) : undefined}
                      />
                    ))}
                  </ol>
                  <button
                    type="button"
                    onClick={() => addTask(gi)}
                    className="mt-3 flex items-center gap-2 text-sm text-fg-secondary transition-colors hover:text-fg"
                  >
                    <PlusIcon />
                    <span>Add task{g.project_id && g.project_id !== "other" ? ` to ${projectName(g.project_id)}` : ""}</span>
                  </button>
                </Card>
              );
            })}
            <button
              type="button"
              onClick={() => setGroups((gs) => [...gs, { project_id: "", project_other: "", tasks: [emptyTask()] }])}
              className="flex items-center gap-2 px-1 text-sm text-fg-secondary transition-colors hover:text-fg"
            >
              <PlusIcon />
              <span>Add another project</span>
            </button>
          </div>
        </section>
      )}

      {!autoOff && (
      <Field label="Note for your manager (optional)">
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          className={cx(
            "w-full rounded-lg border border-control-line bg-control px-3 py-2 text-sm text-fg",
            "placeholder:text-placeholder transition-colors hover:border-line-interactive",
            "outline-none focus:border-focus focus:ring-3 focus:ring-focus/20",
          )}
          placeholder="Anything they should know about today"
        />
      </Field>
      )}

      <div className="space-y-3">
        {offReason && !autoOff && (
          <Notice tone="info">
            {offReason}. {dayOff ? "Marked as a day off." : "You're working on a day off."}
          </Notice>
        )}
        {offAsk && workingOnOff && (
          <Card className="border-warning/40 p-4">
            <p className="text-sm text-fg">
              {dateLabel} is a day off ({offReason}). You&apos;re logging work on it. Is this the right date?
            </p>
            <div className="mt-3 flex gap-2">
              <Button size="sm" type="button" disabled={pending} onClick={() => save(offAsk.submit, true)}>
                Yes, I worked on {dateLabel}
              </Button>
              <Button size="sm" variant="secondary" type="button" onClick={() => setOffAsk(null)}>
                No, go back
              </Button>
            </div>
          </Card>
        )}
        {confirmLow && (
          <Card className="border-warning/40 p-4">
            <p className="text-sm text-fg">
              You&apos;ve logged {formatHours(total)}, less than the usual {formatHours(expected)}. Submit anyway?
            </p>
            <div className="mt-3 flex gap-2">
              <Button size="sm" type="button" disabled={pending} onClick={() => save(true)}>
                Submit anyway
              </Button>
              <Button size="sm" variant="secondary" type="button" onClick={() => setConfirmLow(false)}>
                Keep editing
              </Button>
            </div>
          </Card>
        )}
        {!autoOff && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={pending} onClick={() => save(true)}>
            {pending ? "Saving…" : managerName ? `Submit to ${managerName}` : "Submit"}
          </Button>
          <Button type="button" variant="secondary" disabled={pending} onClick={() => save(false)}>
            Save draft
          </Button>
          {result && <Notice tone={result.ok ? "success" : "danger"}>{result.message}</Notice>}
        </div>
        )}
        {!autoOff && <p className="text-xs text-muted">Once submitted, the day is locked unless your manager sends it back.</p>}
      </div>
    </div>
  );
}

function PlusIcon() {
  return (
    <span className="grid size-8 flex-none place-items-center rounded-full border border-primary/60 bg-primary-light text-lg leading-none text-primary">
      +
    </span>
  );
}

function TaskRow({
  n,
  task,
  error,
  onChange,
  onRemove,
}: {
  n: number;
  task: TaskInput;
  error?: string;
  onChange: (patch: Partial<TaskInput>) => void;
  onRemove?: () => void;
}) {
  return (
    <li className={cx("space-y-2 rounded-lg", error && "bg-danger/5 p-2")}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          <Input
            value={task.description}
            onChange={(e) => onChange({ description: e.target.value })}
            placeholder="What did you work on?"
            aria-label={`Task ${n} description`}
          />
        </div>
        <div className="w-24">
          <Input
            type="number"
            inputMode="decimal"
            min={0.25}
            max={24}
            step={0.25}
            value={task.hours}
            onChange={(e) => onChange({ hours: e.target.value })}
            placeholder="hours"
            aria-label={`Task ${n} hours`}
          />
        </div>
        <div className="w-36">
          <Select
            value={task.status}
            onChange={(e) => onChange({ status: e.target.value as TaskStatus })}
            aria-label={`Task ${n} status`}
          >
            {(Object.keys(taskStatusLabel) as TaskStatus[]).map((s) => (
              <option key={s} value={s}>
                {taskStatusLabel[s]}
              </option>
            ))}
          </Select>
        </div>
        {onRemove && (
          <Button variant="ghost" size="sm" type="button" onClick={onRemove} aria-label={`Remove task ${n}`}>
            ×
          </Button>
        )}
      </div>
      {task.status === "blocked" && (
        <Input
          value={task.blocker}
          onChange={(e) => onChange({ blocker: e.target.value })}
          placeholder="What's blocking it?"
          aria-label={`Task ${n} blocker`}
        />
      )}
      {error && <Notice tone="danger">{error}</Notice>}
    </li>
  );
}

function ReadOnlyDay({
  saved,
  projectName,
  managerName,
}: {
  saved: SavedDay | null;
  projectName: (id: string) => string | undefined;
  managerName: string | null;
}) {
  if (!saved) {
    return (
      <Card className="p-5">
        <p className="text-sm text-fg-secondary">Nothing was logged for this day, and it&apos;s too far back to add now.</p>
      </Card>
    );
  }
  const total = totalOf(saved.tasks);
  return (
    <div className="space-y-6">
      <Card className="flex flex-wrap items-center gap-3 p-5">
        <Badge tone={stateTone[saved.state]}>{dayStateLabel[saved.state]}</Badge>
        <span className="text-sm text-fg">{dayStatusLabel[saved.status]}</span>
        {!isDayOff(saved.status) && <span className="text-sm text-fg-secondary">{formatHours(total)} logged</span>}
        <span className="text-sm text-muted sm:ml-auto">
          {saved.state === "approved"
            ? `Approved${managerName ? ` by ${managerName}` : ""}`
            : `Waiting for ${managerName ?? "approval"}`}
        </span>
      </Card>
      {saved.tasks.length > 0 && (
        <Card className="overflow-hidden">
          <TaskList
            tasks={saved.tasks.map((t) => ({
              description: t.description,
              project: t.project_id === "other" ? t.project_other : t.project_id ? (projectName(t.project_id) ?? "") : "",
              hours: Number(t.hours),
              status: t.status,
              blocker: t.blocker,
            }))}
          />
        </Card>
      )}
      {saved.note && (
        <div>
          <Eyebrow>Note</Eyebrow>
          <p className="mt-2 text-sm text-fg-secondary">{saved.note}</p>
        </div>
      )}
    </div>
  );
}
