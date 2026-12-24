import { siteUrl } from "./email";
import { mailLayout } from "./email-template";

/** The 2026 Christmas greeting from the IDEO Graphics team. The banner is a still image. */
export function xmasEmail(fullName: string | null) {
  const site = siteUrl();
  const first = (fullName ?? "").trim().split(/\s+/)[0] || "there";
  const hero = `<img src="${site}/email/xmas-banner.png" width="540" height="190" alt="Merry Christmas" style="display:block;width:100%;height:auto;border:0">`;
  const html = mailLayout({
    preheader: "Warm wishes from everyone at IDEO Graphics.",
    hero,
    title: `Merry Christmas, ${first}! 🎄`,
    body: `<p style="margin:0">Thank you for the work, the ideas and the good days this year. Every project we shipped came from people like you.</p>
<p style="margin:12px 0 0">Wishing you and your family a warm, happy Christmas and a restful break. We can't wait to see what we create together next year.</p>
<p style="margin:16px 0 0">With love,<br><strong>The IDEO Graphics team</strong></p>`,
    footer: "A Christmas greeting from everyone at IDEO Graphics.",
  });
  const text = `Merry Christmas, ${first}!\n\nThank you for the work, the ideas and the good days this year. Wishing you and your family a warm, happy Christmas and a restful break.\n\nWith love,\nThe IDEO Graphics team\n`;
  return { subject: "Merry Christmas from IDEO Graphics 🎄", html, text };
}
