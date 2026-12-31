import { siteUrl } from "./email";
import { mailLayout } from "./email-template";

/** The first-working-day-of-2027 greeting (desk mock M). The banner is an animated GIF. */
export function newWorkYearEmail(fullName: string | null) {
  const site = siteUrl();
  const first = (fullName ?? "").trim().split(/\s+/)[0] || "there";
  const hero = `<img src="${site}/email/newworkyear-desk.gif" width="540" height="250" alt="Day 1 of the new work year" style="display:block;width:100%;height:auto;border:0">`;
  const html = mailLayout({
    preheader: "Welcome to the new work year from everyone at IDEO Graphics.",
    hero,
    title: `Welcome to the new work year, ${first}! ☀️`,
    body: `<p style="margin:0">Today is the first working day of 2027. Thank you for everything you bring to the team.</p>
<p style="margin:12px 0 0">Let us make this our best year yet, together.</p>
<p style="margin:16px 0 0">Warm wishes,<br><strong>Everyone at IDEO Graphics</strong></p>`,
    footer: "A greeting from everyone at IDEO Graphics.",
  });
  const text = `Welcome to the new work year, ${first}!\n\nToday is the first working day of 2027. Thank you for everything you bring to the team. Let us make this our best year yet, together.\n\nWarm wishes,\nEveryone at IDEO Graphics\n`;
  return { subject: "☀️ Welcome to the new work year, from IDEO Graphics", html, text };
}
