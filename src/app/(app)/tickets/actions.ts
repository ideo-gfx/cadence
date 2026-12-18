"use server";

import { revalidatePath } from "next/cache";
import { getProfile } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { notify } from "@/lib/notify";
import {
  IMAGE_TYPES, MAX_FILES, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, MAX_VIDEO_SECONDS, REOPEN_DAYS, VIDEO_TYPES,
  canHandle, categories, handlerIds, statusLabel, ticketRef, ticketsNotReady,
  type Ticket, type TicketCategory, type TicketStatus,
} from "@/lib/tickets";

export type ActionState = { ok: boolean; message: string; id?: string } | null;
export type UploadedFile = { path: string; name: string; mime: string; size: number; duration: number | null };

const SETUP = "Tickets aren't switched on yet. Run supabase/migrations/0033_tickets.sql in the Supabase SQL Editor.";
const fail = (e: unknown): ActionState => ({
  ok: false,
  message: ticketsNotReady(e as { message?: string }) ? SETUP : ((e as Error).message ?? "Something went wrong."),
});

export async function createTicket(input: { category: TicketCategory; title: string; description: string; files: UploadedFile[] }): Promise<ActionState> {
  try {
    const me = await getProfile();
    if (!me) return { ok: false, message: "Sign in again." };
    if (!categories.includes(input.category)) return { ok: false, message: "Pick a category." };
    const title = input.title.trim();
    const description = input.description.trim();
    if (!title) return { ok: false, message: "Add a short title." };
    if (!description) return { ok: false, message: "Describe what happened." };
    if (input.files.length > MAX_FILES) return { ok: false, message: `Attach up to ${MAX_FILES} files.` };
    for (const f of input.files) {
      if (!f.path.startsWith(`${me.id}/`)) return { ok: false, message: "That file isn't yours." };
      const isImage = IMAGE_TYPES.includes(f.mime);
      const isVideo = VIDEO_TYPES.includes(f.mime);
      if (!isImage && !isVideo) return { ok: false, message: "Use a PNG, JPG, WEBP image or an MP4, WEBM, MOV video." };
      if (isImage && f.size > MAX_IMAGE_BYTES) return { ok: false, message: "Images can be up to 5 MB." };
      if (isVideo && (f.size > MAX_VIDEO_BYTES || (f.duration ?? 0) > MAX_VIDEO_SECONDS + 0.5))
        return { ok: false, message: `Videos can be up to ${MAX_VIDEO_SECONDS} seconds and 25 MB.` };
    }
    const db = createAdminClient();
    const { data, error } = await db.from("tickets").insert({ user_id: me.id, category: input.category, title, description }).select("id, number").single();
    if (error || !data) return fail(error);
    if (input.files.length) {
      await db.from("ticket_files").insert(
        input.files.map((f) => ({ ticket_id: data.id, storage_path: f.path, file_name: f.name, mime_type: f.mime, size_bytes: f.size, duration_s: f.duration })),
      );
    }
    await notify(await handlerIds(db, input.category), {
      category: "system",
      title: `New ticket ${ticketRef(data.number)}`,
      body: `${me.full_name}: ${title}`,
      href: `/tickets/${data.id}`,
    }, me.id);
    revalidatePath("/tickets/all");
    return { ok: true, message: `Ticket ${ticketRef(data.number)} raised.`, id: data.id };
  } catch (e) {
    return fail(e);
  }
}

async function load(id: string) {
  const me = await getProfile();
  if (!me) throw new Error("Sign in again.");
  const db = createAdminClient();
  const { data } = await db.from("tickets").select("*").eq("id", id).maybeSingle();
  const t = data as Ticket | null;
  if (!t) throw new Error("Ticket not found.");
  const handler = canHandle(me, t.category);
  if (!handler && t.user_id !== me.id) throw new Error("You can't open this ticket.");
  return { me, db, t, handler };
}
const touch = (id: string) => {
  revalidatePath(`/tickets/${id}`);
  revalidatePath("/tickets/all");
};

export async function postMessage(ticketId: string, body: string, internal: boolean): Promise<ActionState> {
  try {
    const { me, db, t, handler } = await load(ticketId);
    const text = body.trim();
    if (!text) return { ok: false, message: "Write a message first." };
    const note = internal && handler;
    let reopened = false;
    if (t.status === "resolved" && !handler) {
      const age = Date.now() - new Date(t.resolved_at ?? t.updated_at).getTime();
      if (age > REOPEN_DAYS * 86400000) return { ok: false, message: `This ticket was resolved more than ${REOPEN_DAYS} days ago. Raise a new one.` };
      reopened = true;
    }
    const { error } = await db.from("ticket_messages").insert({ ticket_id: t.id, author_id: me.id, body: text, internal: note });
    if (error) return fail(error);
    await db.from("tickets").update({ updated_at: new Date().toISOString(), ...(reopened ? { status: "open", resolved_at: null } : {}) }).eq("id", t.id);
    if (!note) {
      if (handler) {
        await notify([t.user_id], { category: "system", title: `Reply on ${ticketRef(t.number)}`, body: text.slice(0, 140), href: `/tickets/${t.id}` }, me.id);
      } else {
        const ids = [...(t.assignee_id ? [t.assignee_id] : await handlerIds(db, t.category))];
        await notify(ids, { category: "system", title: `${me.full_name} replied on ${ticketRef(t.number)}`, body: text.slice(0, 140), href: `/tickets/${t.id}` }, me.id);
      }
    }
    touch(t.id);
    return { ok: true, message: reopened ? "Sent. The ticket is open again." : note ? "Note saved." : "Sent." };
  } catch (e) {
    return fail(e);
  }
}

export async function setStatus(ticketId: string, status: TicketStatus): Promise<ActionState> {
  try {
    const { me, db, t, handler } = await load(ticketId);
    if (!handler) return { ok: false, message: "Only the team handling this can change its status." };
    if (!(status in statusLabel)) return { ok: false, message: "Unknown status." };
    const { error } = await db.from("tickets").update({
      status, updated_at: new Date().toISOString(), resolved_at: status === "resolved" ? new Date().toISOString() : null,
    }).eq("id", t.id);
    if (error) return fail(error);
    await notify([t.user_id], { category: "system", title: `${ticketRef(t.number)} is now ${statusLabel[status].toLowerCase()}`, body: t.title, href: `/tickets/${t.id}` }, me.id);
    touch(t.id);
    return { ok: true, message: `Marked ${statusLabel[status].toLowerCase()}.` };
  } catch (e) {
    return fail(e);
  }
}

export async function assignTicket(ticketId: string, assigneeId: string): Promise<ActionState> {
  try {
    const { me, db, t, handler } = await load(ticketId);
    if (!handler) return { ok: false, message: "Only the team handling this can assign it." };
    if (assigneeId && !(await handlerIds(db, t.category)).includes(assigneeId)) return { ok: false, message: "That person doesn't handle this category." };
    const { error } = await db.from("tickets").update({
      assignee_id: assigneeId || null, updated_at: new Date().toISOString(), ...(t.status === "open" && assigneeId ? { status: "in_progress" } : {}),
    }).eq("id", t.id);
    if (error) return fail(error);
    await notify([assigneeId], { category: "system", title: `${ticketRef(t.number)} assigned to you`, body: t.title, href: `/tickets/${t.id}` }, me.id);
    touch(t.id);
    return { ok: true, message: assigneeId ? "Assigned." : "Unassigned." };
  } catch (e) {
    return fail(e);
  }
}
