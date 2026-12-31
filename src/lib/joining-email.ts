import { esc, siteUrl } from "./email";
import { mailButton, mailLayout, mailRows, MAIL } from "./email-template";
import { describeItem, missingFiles, progress, type Joining } from "./joining";

// Emails for the joining form. No salary figures or ID numbers go into either one.
const p = (html: string, top = 12) => `<p style="margin:${top}px 0 0">${html}</p>`;
const firstName = (name: string | null) => (name ?? "").trim().split(/\s+/)[0] || "there";
const formUrl = () => `${siteUrl()}/joining`;
const note = (html: string) => `<p style="margin:18px 0 0;font-size:13px;color:${MAIL.muted}">${html}</p>`;

// The owner asked everyone to finish by end of day on this date. The line drops out of the emails afterwards.
const DUE = { date: "2027-01-01", label: "end of day Friday, 1 January 2027" };
const dueLine = () => (new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) <= DUE.date ? `Please submit by ${DUE.label}.` : "");

/** Sent when HR sends someone the form. */
export function joiningInviteEmail(fullName: string | null) {
  const first = firstName(fullName);
  const due = dueLine();
  const html = mailLayout({
    preheader: "Upload your documents so HR can start your background verification.",
    eyebrow: "Action needed",
    title: "Submit your joining documents",
    body: `<p style="margin:0">Hi ${esc(first)},</p>
${p("HR has asked you to fill in your joining form. It saves as you go, so you can finish it in more than one sitting.")}
${due ? p(`<strong>${due}</strong>`) : ""}
${p("<strong>Keep these ready:</strong>", 16)}
${mailRows([
  { title: "ID proof", detail: "Masked Aadhaar. Passport if you have one." },
  { title: "Education", detail: "SSLC, 12th or diploma and UG. PG and certifications if you have them." },
  { title: "Previous companies", detail: "Offer and relieving letters, dates and CTC. Skip if IDEO is your first." },
  { title: "IDEO Graphics letter", detail: "Your signed offer or appraisal letter." },
])}
${mailButton(`${formUrl()}`, "Fill in your joining form")}
<p style="margin:18px 0 0;font-size:13px;color:${MAIL.muted}">PDF, JPG or PNG, up to 10 MB each. Sign in with your work email. Please upload files in Cadence only; don't reply with attachments.</p>`,
    footer: "Sent because HR asked you to submit your documents.",
  });
  const text = `Hi ${first},\n\nHR has asked you to fill in your joining form: ${formUrl()}\n${due ? `${due}\n` : ""}\nKeep ready: masked Aadhaar, education certificates, offer and relieving letters from previous companies, and your IDEO offer or appraisal letter. PDF, JPG or PNG, up to 10 MB each. Upload files in Cadence only.\n`;
  return { subject: "Action needed: submit your joining documents", html, text };
}

/** Sent when HR clicks Remind. Shows where this person's own form stands. */
export function joiningReminderEmail(fullName: string | null, data: Joining) {
  const first = firstName(fullName);
  const due = dueLine();
  const { done, total } = progress(data);
  const returned = data.items.filter((i) => i.status === "returned");
  const rows = returned.length
    ? returned.map((i) => {
        const d = describeItem(i, data.companies);
        return { title: d.name, detail: `${d.group} · HR: ${i.hr_note}`, tone: "warn" as const };
      })
    : missingFiles(data).map((m) => ({ ...m, tone: "warn" as const }));
  const count = returned.length === 1 ? "1 file" : `${returned.length} files`;
  const pct = Math.round((done / total) * 100);
  const bar = (width: number, colour: string, radius: string) => `<td width="${width}%" style="height:6px;background:${colour};border-radius:${radius};font-size:0">&nbsp;</td>`;
  const meter = `<div style="margin-top:18px;padding:16px 18px;background:#f8f6f9;border-radius:10px">
<div style="font-size:24px;font-weight:700;color:#17151b;line-height:1.2">${done} of ${total}</div><div style="font-size:13px;color:#6d6670">required files uploaded</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:10px"><tr>${
    pct <= 0 ? bar(100, "#d9cfd9", "6px") : pct >= 100 ? bar(100, MAIL.brand, "6px") : bar(pct, MAIL.brand, "6px 0 0 6px") + bar(100 - pct, "#d9cfd9", "0 6px 6px 0")
  }</tr></table></div>`;
  const lead = returned.length
    ? `HR sent ${count} back. Upload ${returned.length === 1 ? "it" : "them"} again and submit the form.`
    : "HR sent you a reminder. Your background verification starts once you submit the form.";
  const title = returned.length ? "Please upload again" : "Your joining form is still waiting";
  const next = returned.length || rows.length ? "" : p("All your files are in. Review them and submit the form.", 16);
  const html = mailLayout({
    preheader: returned.length ? `HR sent ${count} back.` : rows.length ? `${total - done} required ${total - done === 1 ? "file is" : "files are"} still missing.` : "Your files are in. Submit the form.",
    eyebrow: "Reminder",
    title,
    body: `<p style="margin:0">Hi ${esc(first)},</p>
${p(esc(lead))}
${due ? p(`<strong>${due}</strong>`) : ""}
${meter}
${rows.length ? p(`<strong>${returned.length ? "Sent back" : "Still missing"}:</strong>`, 16) + mailRows(rows) : next}
${mailButton(formUrl(), "Finish your form")}
${note("Everything you uploaded so far is saved.")}`,
    footer: "Sent because HR sent you a reminder.",
  });
  const list = rows.map((r) => `- ${r.title}${"detail" in r && r.detail ? ` (${r.detail})` : ""}`).join("\n");
  const text = `Hi ${first},\n\n${lead}\n${due ? `${due}\n` : ""}${done} of ${total} required files uploaded.\n${list}\n\nFinish your form: ${formUrl()}\n`;
  return { subject: returned.length ? "Reminder: upload your documents again" : "Reminder: your joining form is waiting", html, text };
}
