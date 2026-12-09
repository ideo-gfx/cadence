"use client";

import { useState, useTransition } from "react";
import { Button, Card, Input, Notice, cx } from "@/components/ui";
import { hrApproveDays, hrReturnDay, type HrDayResult } from "./actions";

export type QueueDay = {
  id: string;
  person: string;
  date: string;
  detail: string;
  /** Days left before it approves itself. */
  autoIn: number;
  own: boolean;
};

/** Worksheets the reporting manager approved. HR or an admin gives the final approval. */
export function DayQueue({ days }: { days: QueueDay[] }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<HrDayResult | null>(null);
  const [returning, setReturning] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const mine = days.filter((d) => !d.own);

  const approve = (ids: string[]) =>
    start(async () => {
      setResult(await hrApproveDays(ids));
    });
  const sendBack = (id: string) =>
    start(async () => {
      const res = await hrReturnDay(id, reason);
      setResult(res);
      if (res.ok) {
        setReturning(null);
        setReason("");
      }
    });

  return (
    <Card className="mt-3 overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-line-subtle px-4 py-3">
        <span className="text-sm text-fg">
          <strong className="font-semibold">{days.length}</strong> waiting for your approval
        </span>
        <div className="flex items-center gap-3 sm:ml-auto">
          {result && <Notice tone={result.ok ? "success" : "danger"}>{result.message}</Notice>}
          <Button size="sm" disabled={pending || mine.length === 0} onClick={() => approve(mine.map((d) => d.id))}>
            {pending ? "Working…" : mine.length ? `Approve all (${mine.length})` : "Approve all"}
          </Button>
        </div>
      </div>
      {days.length === 0 ? (
        <p className="p-4 text-sm text-muted">No worksheets waiting.</p>
      ) : (
        <ul className="divide-y divide-line-subtle">
          {days.map((d) => (
            <li key={d.id} className="px-4 py-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-sm font-medium text-fg">{d.person}</span>
                <span className="text-sm text-fg-secondary">{d.date}</span>
                <span className="text-xs text-muted">{d.detail}</span>
                <span className={cx("text-xs", d.autoIn === 0 ? "font-medium text-warning" : "text-muted")}>
                  {d.autoIn === 0 ? "auto-approves tonight" : `auto-approves in ${d.autoIn} day${d.autoIn === 1 ? "" : "s"}`}
                </span>
                <span className="ml-auto flex gap-2">
                  {d.own ? (
                    <span className="text-xs text-muted">Someone else approves your own</span>
                  ) : (
                    <>
                      <Button size="sm" variant="ghost" disabled={pending} onClick={() => setReturning(returning === d.id ? null : d.id)}>
                        Send back
                      </Button>
                      <Button size="sm" disabled={pending} onClick={() => approve([d.id])}>
                        Approve
                      </Button>
                    </>
                  )}
                </span>
              </div>
              {returning === d.id && (
                <form
                  className="mt-2 flex flex-wrap items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendBack(d.id);
                  }}
                >
                  <div className="min-w-0 flex-1 basis-64">
                    <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is it going back?" aria-label="Reason" />
                  </div>
                  <Button size="sm" disabled={pending || !reason.trim()}>
                    Send back
                  </Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
