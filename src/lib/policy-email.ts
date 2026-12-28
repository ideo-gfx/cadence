import { esc, siteUrl } from "./email";
import { MAIL, mailButton, mailLayout, mailRows } from "./email-template";

const rows: { title: string; detail: string }[] = [
  { title: "Earned leave: 12 days a year", detail: "After 12 months of service. Up to 24 days carry forward. 15 days' notice." },
  { title: "Casual leave: 12 days a year", detail: "2 days' notice. Does not carry forward." },
  { title: "Sick leave: 12 days a year", detail: "Medical certificate for 2 or more days. Does not carry forward." },
  { title: "First 6 months", detail: "6 casual and 6 sick leave." },
];

/** HR's note that the leave policy changed (leave year 2027). Sent once, from the Leave page. */
export function policyEmail(fullName: string | null) {
  const site = siteUrl();
  const first = (fullName ?? "").trim().split(/\s+/)[0] || "there";
  const intro = "Our updated leave policy is now in Cadence. It applies to full-time employees, and the leave year runs from 1 January to 31 December.";
  const read = "Please read the full policy under Documents > Company policies, including maternity leave and the restrictions on when leave can be taken.";
  const balances = "Leave balances are still being audited, as Cadence was introduced at the year-end. They will be visible on the Leave page by 31 December, including any leave carried over from 2026. The 2027 holiday calendar will follow.";
  const html = mailLayout({
    preheader: "Leave year January to December. Balances by 31 December.",
    eyebrow: "HR IDEO",
    title: "Updated leave policy",
    body: `<p style="margin:0">Hi ${esc(first)},</p><p style="margin:12px 0 0">${esc(intro)}</p>${mailRows(rows)}
<p style="margin:16px 0 0">${esc(read)}</p><p style="margin:12px 0 0">${esc(balances)}</p>${mailButton(`${site}/documents`, "Read the policy")}
<p style="margin:14px 0 0"><a href="${site}/leave" style="color:${MAIL.brand}">See your leave balance</a></p>
<p style="margin:20px 0 0">Regards,<br><strong>HR, IDEO Graphics</strong></p>`,
  });
  const text = `Hi ${first},\n\n${intro}\n\n${rows.map((r) => `- ${r.title}. ${r.detail}`).join("\n")}\n\n${read}\n${site}/documents\n\n${balances}\n${site}/leave\n\nRegards,\nHR, IDEO Graphics\n`;
  return { subject: "HR IDEO: updated leave policy in Cadence", html, text };
}
