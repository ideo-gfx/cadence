import { siteUrl } from "./email";
import { mailLayout } from "./email-template";

/** The 2027 New Year greeting (night city mock G). The banner is an animated GIF: a countdown, then fireworks. */
export function newYearEmail(fullName: string | null) {
  const site = siteUrl();
  const first = (fullName ?? "").trim().split(/\s+/)[0] || "there";
  const hero = `<img src="${site}/email/newyear-countdown.gif" width="540" height="250" alt="Happy New Year 2027" style="display:block;width:100%;height:auto;border:0">`;
  const html = mailLayout({
    preheader: "Happy New Year from everyone at IDEO Graphics!",
    hero,
    title: `Happy New Year, ${first}! 🎆`,
    body: `<p style="margin:0">Thank you for a wonderful 2026. Every project we shipped came from people like you.</p>
<p style="margin:12px 0 0">Here is to a brighter, happier 2027 for you and your family. We can't wait to see what we create together.</p>
<p style="margin:16px 0 0">Warm wishes,<br><strong>Everyone at IDEO Graphics</strong></p>`,
    footer: "A New Year wish from everyone at IDEO Graphics.",
  });
  const text = `Happy New Year, ${first}!\n\nThank you for a wonderful 2026. Here is to a brighter, happier 2027 for you and your family.\n\nWarm wishes,\nEveryone at IDEO Graphics\n`;
  return { subject: "🎆 Happy New Year from IDEO Graphics", html, text };
}
