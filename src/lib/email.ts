import { Resend } from "resend";

/**
 * Email goes out only when EMAIL_ENABLED=true and Resend is configured
 * (RESEND_API_KEY, EMAIL_FROM such as "Cadence <cadence@ideogfx.com>").
 * Otherwise sends are skipped and logged, so everything else still works.
 */
export function emailConfigured() {
  // Email is for GA only: BA (Vercel preview) and local runs never send, whatever the env vars say.
  const onGA = !process.env.VERCEL_ENV || process.env.VERCEL_ENV === "production";
  return onGA && process.env.EMAIL_ENABLED === "true" && !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM;
}

export type Email = { to: string[]; subject: string; html: string; text: string };

/** Test accounts (username starts with "qa": qa1, qa2, qa3, qa4...; also "aq2", as the owner listed it) never get email. */
export const isTestAccount = (address: string) => /^(qa|aq2$)/i.test(address.trim().split("@")[0]);

export async function sendEmail(input: Email): Promise<{ sent: boolean; error?: string }> {
  const email = { ...input, to: input.to.filter((a) => !isTestAccount(a)) };
  if (email.to.length === 0) return { sent: false, error: "No recipients." };
  if (!emailConfigured()) {
    console.log(`[email off] would send "${email.subject}" to ${email.to.length} recipient(s)`);
    return { sent: false };
  }
  const resend = new Resend(process.env.RESEND_API_KEY);
  // One message per recipient so people don't see each other's addresses.
  // Resend takes up to 100 messages per batch.
  for (let i = 0; i < email.to.length; i += 100) {
    const { error } = await resend.batch.send(
      email.to
        .slice(i, i + 100)
        .map((to) => ({ from: process.env.EMAIL_FROM!, to, subject: email.subject, html: email.html, text: email.text })),
    );
    if (error) return { sent: false, error: error.message };
  }
  return { sent: true };
}

export const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL ?? "https://cadence.ideogfx.com").replace(/\/$/, "");

/** Escapes text for use inside HTML. */
export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Sends a different message to each recipient (e.g. a personal greeting). Returns the addresses that went out. */
export async function sendEach(items: { to: string; subject: string; html: string; text: string }[]): Promise<{ sent: string[]; error?: string }> {
  const list = items.filter((i) => !isTestAccount(i.to));
  if (list.length === 0 || !emailConfigured()) return { sent: [] };
  const resend = new Resend(process.env.RESEND_API_KEY);
  const sent: string[] = [];
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    const { error } = await resend.batch.send(chunk.map((m) => ({ from: process.env.EMAIL_FROM!, ...m })));
    if (error) return { sent, error: error.message };
    sent.push(...chunk.map((m) => m.to));
  }
  return { sent };
}

export type Attachment = { filename: string; content: Buffer };

/**
 * Sends one message per recipient with file attachments (Resend's batch endpoint takes none).
 * Same rules as the other senders: GA only, test accounts skipped. Returns the addresses that went out.
 */
export async function sendEachWithAttachments(
  items: { to: string; subject: string; html: string; text: string }[],
  attachments: Attachment[],
): Promise<{ sent: string[]; error?: string }> {
  const list = items.filter((i) => !isTestAccount(i.to));
  if (list.length === 0 || !emailConfigured()) return { sent: [] };
  const resend = new Resend(process.env.RESEND_API_KEY);
  const sent: string[] = [];
  for (const m of list) {
    const { error } = await resend.emails.send({ from: process.env.EMAIL_FROM!, ...m, attachments });
    if (error) return { sent, error: error.message };
    sent.push(m.to);
  }
  return { sent };
}

/**
 * Sends one message to `to` with everyone in `cc` copied (a birthday wish). Same rules as the
 * other senders: GA only, test accounts never get mail and are never listed in Cc.
 */
export async function sendWithCc(input: { to: string; cc: string[]; subject: string; html: string; text: string }): Promise<{ sent: boolean; error?: string }> {
  if (isTestAccount(input.to)) return { sent: false, error: "No recipients." };
  if (!emailConfigured()) {
    console.log(`[email off] would send "${input.subject}" to 1 recipient with ${input.cc.length} in Cc`);
    return { sent: false };
  }
  const cc = input.cc.filter((a) => !isTestAccount(a) && a.toLowerCase() !== input.to.toLowerCase());
  const resend = new Resend(process.env.RESEND_API_KEY);
  const { error } = await resend.emails.send({ from: process.env.EMAIL_FROM!, to: input.to, cc, subject: input.subject, html: input.html, text: input.text });
  return error ? { sent: false, error: error.message } : { sent: true };
}
