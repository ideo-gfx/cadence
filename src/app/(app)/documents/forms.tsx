"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Field, Input, Notice, Select, DateField } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import {
  ALLOWED, MAX_BYTES, bgvLabel, disputeLabel, docTypeLabel, personDocTypes,
  type BgvStatus, type DisputeStatus, type DocType,
} from "@/lib/vault";
import {
  addDocument, raiseDispute, removeDocument, removeEntry, saveEntry, setBgv, updateDispute,
  type ActionState, type FileMeta,
} from "./actions";

function Status({ state }: { state: ActionState }) {
  return state ? <Notice tone={state.ok ? "success" : "danger"}>{state.message}</Notice> : null;
}

/** Sends the file straight to the private bucket from the browser (keeps big files off the server). */
async function upload(prefix: string, file: File): Promise<FileMeta> {
  if (!ALLOWED.includes(file.type)) throw new Error("Use a PDF, JPG or PNG file.");
  if (file.size > MAX_BYTES) throw new Error("The file is over 10 MB.");
  const safe = file.name.replace(/[^\w.\-]+/g, "_");
  const path = `${prefix}/${crypto.randomUUID()}-${safe}`;
  const { error } = await createClient().storage.from("vault").upload(path, file, { contentType: file.type });
  if (error) throw new Error(error.message);
  return { path, name: file.name, mime: file.type, size: file.size };
}

const FILE_HINT = "PDF, JPG or PNG, up to 10 MB";

export function UploadForm({ userId }: { userId: string | null }) {
  const [state, setState] = useState<ActionState>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function submit(form: HTMLFormElement) {
    const f = new FormData(form);
    const file = f.get("file") as File;
    if (!file?.size) return setState({ ok: false, message: "Choose a file." });
    setBusy(true);
    try {
      const meta = await upload(userId ?? "policies", file);
      const res = await addDocument(userId, {
        doc_type: String(f.get("doc_type") ?? "policy") as DocType,
        title: String(f.get("title") ?? ""),
        expiry_on: String(f.get("expiry_on") ?? ""),
        file: meta,
      });
      setState(res);
      if (res?.ok) { form.reset(); router.refresh(); }
    } catch (e) {
      setState({ ok: false, message: (e as Error).message });
    }
    setBusy(false);
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(e.currentTarget); }} className="grid gap-3 border-t border-line-subtle p-5 sm:grid-cols-2 lg:grid-cols-[10rem_1fr_10rem_1fr_auto] lg:items-end">
      {userId ? (
        <Field label="Type">
          <Select name="doc_type" defaultValue="offer_letter">
            {personDocTypes.map((t) => <option key={t} value={t}>{docTypeLabel[t]}</option>)}
          </Select>
        </Field>
      ) : <div className="hidden lg:block" />}
      <Field label="Title"><Input name="title" placeholder={userId ? "Aadhaar, Offer letter…" : "Leave policy, Handbook…"} required /></Field>
      <Field label="Expiry (optional)"><DateField name="expiry_on" /></Field>
      <Field label={`File (${FILE_HINT})`}><Input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png" required /></Field>
      <Button type="submit" disabled={busy}>{busy ? "Uploading…" : "Upload"}</Button>
      <div className="sm:col-span-2 lg:col-span-5"><Status state={state} /></div>
    </form>
  );
}

export function EntryForm({ userId, kind }: { userId: string; kind: "education" | "experience" }) {
  const [state, setState] = useState<ActionState>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const edu = kind === "education";
  async function submit(form: HTMLFormElement) {
    const f = new FormData(form);
    const file = f.get("file") as File;
    setBusy(true);
    try {
      const meta = file?.size ? await upload(userId, file) : null;
      const res = await saveEntry(userId, {
        kind,
        title: String(f.get("title") ?? ""),
        org: String(f.get("org") ?? ""),
        started_on: String(f.get("started_on") ?? ""),
        ended_on: String(f.get("ended_on") ?? ""),
        file: meta,
      });
      setState(res);
      if (res?.ok) { form.reset(); router.refresh(); }
    } catch (e) {
      setState({ ok: false, message: (e as Error).message });
    }
    setBusy(false);
  }
  return (
    <details className="group border-t border-line-subtle">
      <summary className="cursor-pointer list-none px-5 py-3.5 text-sm font-medium text-brand-fg hover:bg-hover">
        + Add more {edu ? "education" : "experience"}
      </summary>
      <form onSubmit={(e) => { e.preventDefault(); void submit(e.currentTarget); }} className="grid gap-3 p-5 pt-2 sm:grid-cols-2 lg:grid-cols-3">
        <Field label={edu ? "Qualification" : "Role"}><Input name="title" placeholder={edu ? "B.Des, Animation" : "Motion Designer"} required /></Field>
        <Field label={edu ? "Institution" : "Company"}><Input name="org" required /></Field>
        <Field label={`${edu ? "Certificate" : "Experience letter"} (optional)`}><Input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png" /></Field>
        <Field label="From"><DateField name="started_on" /></Field>
        <Field label={edu ? "To" : "To (empty if current)"}><DateField name="ended_on" /></Field>
        <div className="flex items-end"><Button type="submit" fullWidth disabled={busy}>{busy ? "Saving…" : "Save"}</Button></div>
        <div className="sm:col-span-2 lg:col-span-3"><Status state={state} /></div>
      </form>
    </details>
  );
}

export function RemoveButton({ id, entry }: { id: string; entry?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost" size="sm" disabled={pending}
      onClick={() => { if (confirm("Remove this and its file?")) start(async () => void (entry ? await removeEntry(id) : await removeDocument(id))); }}
    >
      {pending ? "…" : "Remove"}
    </Button>
  );
}

export function RaiseIssue({ kind, refId, label }: { kind: "document" | "entry" | "bgv" | "other"; refId: string | null; label: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [state, setState] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  if (!open) return <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>Raise issue</Button>;
  return (
    <div className="mt-2 w-full min-w-64 space-y-2">
      <textarea
        value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="What is wrong?"
        className="w-full rounded-lg border border-control bg-control p-2 text-sm"
      />
      <div className="flex gap-2">
        <Button size="sm" disabled={pending} onClick={() => start(async () => { const r = await raiseDispute({ kind, id: refId, label }, text); setState(r); if (r?.ok) { setOpen(false); setText(""); } })}>
          {pending ? "Sending…" : "Send to HR"}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      <Status state={state} />
    </div>
  );
}

export function BgvControl({ userId, status, note }: { userId: string; status: BgvStatus; note: string }) {
  const [state, setState] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  const [n, setN] = useState(note);
  // Reload after saving: refreshing in place sometimes left the highlighted status one click behind.
  const set = (s: BgvStatus) => start(async () => {
    const r = await setBgv(userId, s, n);
    setState(r);
    if (r?.ok) window.location.reload();
  });
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="inline-flex overflow-hidden rounded-lg border border-control">
        {(Object.keys(bgvLabel) as BgvStatus[]).map((s) => (
          <button
            key={s} disabled={pending} onClick={() => set(s)}
            className={`border-r border-control px-3 py-1.5 text-sm last:border-0 ${s === status ? "bg-primary text-white" : "hover:bg-hover"}`}
          >
            {bgvLabel[s]}
          </button>
        ))}
      </div>
      <input
        value={n} onChange={(e) => setN(e.target.value)} placeholder="Note (optional, saved with the next change)"
        className="w-72 rounded-lg border border-control bg-control px-2 py-1 text-sm"
      />
      <Status state={state} />
    </div>
  );
}

export function DisputeActions({ id, status, note }: { id: string; status: DisputeStatus; note: string }) {
  const [s, setS] = useState<DisputeStatus>(status);
  const [n, setN] = useState(note);
  const [state, setState] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex min-w-64 flex-col gap-2">
      <Select value={s} onChange={(e) => setS(e.target.value as DisputeStatus)}>
        {(Object.keys(disputeLabel) as DisputeStatus[]).map((k) => <option key={k} value={k}>{disputeLabel[k]}</option>)}
      </Select>
      <input value={n} onChange={(e) => setN(e.target.value)} placeholder="Reply to the employee" className="rounded-lg border border-control bg-control px-2 py-1.5 text-sm" />
      <Button size="sm" disabled={pending} onClick={() => start(async () => setState(await updateDispute(id, s, n)))}>{pending ? "Saving…" : "Save"}</Button>
      <Status state={state} />
    </div>
  );
}
