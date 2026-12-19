import { esc, siteUrl } from "./email";
import { mailLayout } from "./email-template";

/** The birthday wish (mock C: fireworks banner). The banner is an animated GIF, the one kind of motion email apps allow. */
export function birthdayEmail(fullName: string | null) {
  const site = siteUrl();
  const first = (fullName ?? "").trim().split(/\s+/)[0] || "there";
  const hero = `<img src="${site}/email/birthday-fireworks.gif" width="540" height="190" alt="Happy Birthday" style="display:block;width:100%;height:auto;border:0">`;
  const html = mailLayout({
    preheader: `Happy birthday, ${first}! The whole team is wishing you a wonderful day.`,
    hero,
    title: `Happy birthday, ${first}! 🎆`,
    body: `<p style="margin:0">Hi ${esc(first)}, the whole team at IDEO Graphics is lighting up the sky for you today. Enjoy every moment.</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0 0;border-collapse:separate"><tr><td style="padding:14px 16px;background:#f8f6f9;border-radius:10px;font-size:14px;line-height:1.6;color:#17151b"><strong>Team:</strong> a quick reply-all with your wishes makes ${esc(first)}'s day.</td></tr></table>
<p style="margin:16px 0 0;font-size:13px;color:#6d6670">Don't want birthday wishes? Turn on "Hide my birthday" in Settings.</p>`,
    footer: "A birthday wish from everyone at IDEO Graphics.",
  });
  const text = `Happy birthday, ${first}!\n\nThe whole team at IDEO Graphics is wishing you a wonderful day. Team: a quick reply-all with your wishes makes the day.\n`;
  return { subject: `🎂 Happy birthday, ${first}!`, html, text };
}
