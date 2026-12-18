"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button, Field, Icon, Input, Notice, cx } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import {
  IMAGE_TYPES, MAX_FILES, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, MAX_VIDEO_SECONDS, VIDEO_TYPES,
  categories, categoryLabel, type TicketCategory,
} from "@/lib/tickets";
import { createTicket, type UploadedFile } from "./actions";

type Picked = { file: File; duration: number | null };

function videoSeconds(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => { URL.revokeObjectURL(v.src); resolve(v.duration); };
    v.onerror = () => reject(new Error("Couldn't read that video."));
    v.src = URL.createObjectURL(file);
  });
}

export function TicketForm({ userId }: { userId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<TicketCategory>("bug");
  const [files, setFiles] = useState<Picked[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(list: FileList | null) {
    if (!list) return;
    const next = [...files];
    for (const file of Array.from(list)) {
      if (next.length >= MAX_FILES) { setMsg({ ok: false, text: `Up to ${MAX_FILES} files.` }); break; }
      if (IMAGE_TYPES.includes(file.type)) {
        if (file.size > MAX_IMAGE_BYTES) { setMsg({ ok: false, text: `${file.name}: images can be up to 5 MB.` }); continue; }
        next.push({ file, duration: null });
      } else if (VIDEO_TYPES.includes(file.type)) {
        if (file.size > MAX_VIDEO_BYTES) { setMsg({ ok: false, text: `${file.name}: videos can be up to 25 MB.` }); continue; }
        try {
          const d = await videoSeconds(file);
          if (d > MAX_VIDEO_SECONDS + 0.5) { setMsg({ ok: false, text: `${file.name} is ${Math.round(d)} seconds. Videos can be up to ${MAX_VIDEO_SECONDS}.` }); continue; }
          next.push({ file, duration: Math.round(d * 10) / 10 });
        } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
      } else setMsg({ ok: false, text: `${file.name}: use PNG, JPG, WEBP, MP4, WEBM or MOV.` });
    }
    setFiles(next);
    if (input.current) input.current.value = "";
  }

  async function submit(form: HTMLFormElement) {
    const f = new FormData(form);
    setBusy(true);
    setMsg(null);
    try {
      const storage = createClient().storage.from("tickets");
      const uploaded: UploadedFile[] = [];
      for (const { file, duration } of files) {
        const path = `${userId}/${crypto.randomUUID()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
        const { error } = await storage.upload(path, file, { contentType: file.type });
        if (error) throw new Error(error.message);
        uploaded.push({ path, name: file.name, mime: file.type, size: file.size, duration });
      }
      const res = await createTicket({ category, title: String(f.get("title") ?? ""), description: String(f.get("description") ?? ""), files: uploaded });
      if (res?.ok && res.id) { router.push(`/tickets/${res.id}`); return; }
      setMsg({ ok: !!res?.ok, text: res?.message ?? "Something went wrong." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    setBusy(false);
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(e.currentTarget); }} className="grid gap-5">
      <div>
        <span className="mb-1.5 block text-sm font-medium text-fg">Category</span>
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <button key={c} type="button" onClick={() => setCategory(c)} aria-pressed={category === c}
              className={cx("rounded-full border px-3 py-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-focus",
                category === c ? "border-primary bg-primary-light font-semibold text-brand-fg" : "border-line text-fg-secondary hover:bg-hover")}>
              {categoryLabel[c]}
            </button>
          ))}
        </div>
        {(category === "payroll" || category === "leave") && <p className="mt-2 text-xs text-muted">This goes to HR and admin.</p>}
      </div>
      <Field label="Short title"><Input name="title" maxLength={120} placeholder="What's wrong, in a few words" required /></Field>
      <Field label="What happened?">
        <textarea name="description" required rows={5} placeholder="What you did, what you expected, and what you saw."
          className="w-full rounded-lg border border-control-line bg-control px-3 py-2 text-sm text-fg outline-none placeholder:text-placeholder hover:border-line-interactive focus:border-focus focus:ring-3 focus:ring-focus/20" />
      </Field>
      <div>
        <span className="mb-1.5 block text-sm font-medium text-fg">Screenshot, image or video (optional, max {MAX_VIDEO_SECONDS} seconds)</span>
        <button type="button" onClick={() => input.current?.click()}
          className="flex w-full flex-col items-center gap-1 rounded-xl border-[1.5px] border-dashed border-line bg-subtle p-5 text-sm text-muted outline-none hover:border-line-interactive focus-visible:ring-2 focus-visible:ring-focus">
          <Icon name="paperclip" /> Click to add files
          <span className="text-xs">PNG, JPG, WEBP up to 5 MB · MP4, WEBM, MOV up to {MAX_VIDEO_SECONDS} s and 25 MB · up to {MAX_FILES} files</span>
        </button>
        <input ref={input} type="file" multiple hidden accept={[...IMAGE_TYPES, ...VIDEO_TYPES].join(",")} onChange={(e) => void add(e.target.files)} />
        {files.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {files.map((p, i) => (
              <li key={i} className="flex items-center gap-2 rounded-lg border border-line-subtle bg-surface px-3 py-2 text-xs text-fg-secondary">
                <Icon name={p.duration === null ? "image" : "video"} size={16} />
                {p.file.name}{p.duration !== null && ` · ${p.duration}s`}
                <button type="button" aria-label={`Remove ${p.file.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))} className="text-muted hover:text-fg"><Icon name="x" size={16} /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {msg && <Notice tone={msg.ok ? "success" : "danger"}>{msg.text}</Notice>}
      <div><Button type="submit" disabled={busy}>{busy ? "Submitting…" : "Submit ticket"}</Button></div>
    </form>
  );
}
