"use client";

import { useActionState, useState, useTransition } from "react";
import { Button, Checkbox, DateField, Field, Icon, Input, Notice, Select, cx } from "@/components/ui";
import { REACTIONS } from "@/lib/company";
import { deleteAnnouncement, markRead, postAnnouncement, saveBirthday, toggleReaction, togglePin, type ActionState } from "./actions";

export function ComposeForm() {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionState, FormData>(async (p, f) => {
    const r = await postAnnouncement(p, f);
    if (r?.ok) setOpen(false);
    return r;
  }, null);
  if (!open)
    return (
      <div className="flex items-center gap-3">
        {state?.ok && <Notice tone="success">{state.message}</Notice>}
        <Button onClick={() => setOpen(true)}>
          <Icon name="plus" size={16} /> New announcement
        </Button>
      </div>
    );
  return (
    <form action={action} className="grid w-full max-w-xl gap-4">
      <Field label="Title">
        <Input name="title" required maxLength={120} />
      </Field>
      <Field label="Message">
        <textarea name="body" rows={4} maxLength={2000} className="w-full rounded-lg border border-control-line bg-control px-3 py-2 text-sm text-fg outline-none focus:border-focus focus:ring-3 focus:ring-focus/20" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category">
          <Select name="category" defaultValue="company">
            <option value="company">Company</option>
            <option value="policy">Policy</option>
            <option value="event">Event</option>
          </Select>
        </Field>
        <Field label="Hide after (optional)">
          <DateField name="expires_on" />
        </Field>
      </div>
      <Checkbox name="pinned" label="Pin to the top" />
      {state && !state.ok && <Notice tone="danger">{state.message}</Notice>}
      <div className="flex gap-2">
        <Button disabled={pending}>{pending ? "Posting…" : "Post"}</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}

export function Reactions({ id, counts, mine }: { id: string; counts: Record<string, number>; mine: string[] }) {
  const [, start] = useTransition();
  return (
    <div className="flex flex-wrap gap-1.5">
      {REACTIONS.map((e) => (
        <button
          key={e}
          type="button"
          onClick={() => start(() => void toggleReaction(id, e))}
          className={cx(
            "rounded-full border px-2.5 py-0.5 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus",
            mine.includes(e) ? "border-primary bg-primary-light text-brand-fg" : "border-line-subtle text-fg-secondary hover:bg-hover",
          )}
        >
          {e} {counts[e] ?? 0}
        </button>
      ))}
    </div>
  );
}

export function ReadButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button size="sm" variant="secondary" disabled={pending} onClick={() => start(() => void markRead(id))}>
      {pending ? "Saving…" : "Mark as read"}
    </Button>
  );
}

export function PostControls({ id, pinned }: { id: string; pinned: boolean }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex gap-1">
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(() => void togglePin(id, !pinned))}>
        {pinned ? "Unpin" : "Pin"}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => {
          if (confirm("Delete this announcement?")) start(() => void deleteAnnouncement(id));
        }}
      >
        Delete
      </Button>
    </div>
  );
}

export function BirthdayForm({ birthday, hide }: { birthday: string; hide: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveBirthday, null);
  return (
    <form action={action} className="max-w-sm space-y-4">
      <Field label="Date of birth" hint="Colleagues see only the day and month, never the year.">
        <DateField name="birthday" defaultValue={birthday} />
      </Field>
      <Checkbox name="hide" defaultChecked={hide} label="Don't show my birthday to others" />
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        {state && <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice>}
      </div>
    </form>
  );
}
