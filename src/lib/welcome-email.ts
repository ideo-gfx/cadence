import { esc, siteUrl } from "./email";
import { mailButton, mailLayout, mailRows } from "./email-template";

/** The one-time greeting that introduces Cadence (and Cadence Buddy) to everyone. */
export function welcomeEmail(fullName: string | null) {
  const site = siteUrl();
  const first = (fullName ?? "").trim().split(/\s+/)[0] || "there";
  const html = mailLayout({
    preheader: "Meet Cadence, your new HR and work buddy at IDEO.",
    eyebrow: "Welcome to Cadence",
    title: "Meet Cadence, your new HR & work buddy",
    body: `<p style="margin:0">Hi ${esc(first)},</p>
<p style="margin:12px 0 0">Cadence is the new home for your day at IDEO Graphics. It keeps the everyday HR work in one calm place, so you spend less time on admin and more on the work you love.</p>
<p style="margin:16px 0 0;font-weight:600">Here is what it does for you:</p>
${mailRows([
  { title: "Clock in and out", detail: "Check in from the office or from home in a few seconds." },
  { title: "Share your daily update", detail: "Log your tasks and hours, and your manager approves them." },
  { title: "Apply for leave", detail: "Request leave, track your balance and see approvals." },
  { title: "Payslips and documents", detail: "Your payslips, offer letter and files in one secure place." },
])}
<p style="margin:16px 0 0">Sign in with your work email. If you haven't set a password yet, use "Forgot password" on the sign-in page.</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:20px 0 0;border-collapse:separate"><tr><td style="padding:16px 18px;background:#f8f6f9;border-radius:10px"><div style="font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#b92d63">Meet Cadence Buddy</div><div style="margin-top:6px;font-size:15px;line-height:1.6;color:#17151b">Cadence Buddy lives in Google Chat and reminds you of everything: clocking in, sharing your daily update, approvals and more. Open Google Chat, find <strong>Cadence Buddy</strong> under Apps, and say hi to start getting reminders.</div></td></tr></table>
<p style="margin:16px 0 0"><strong>Keep Cadence on your phone.</strong> Open Cadence in your phone's browser and install it as an app. On iPhone, tap Share, then Add to Home Screen. On Android, tap the menu, then Install app. It opens full screen like any other app.</p>
<p style="margin:12px 0 0"><strong>Found something not working?</strong> Raise a support ticket from the <strong>Raise an issue</strong> section in Cadence and we'll look into it.</p>
<p style="margin:12px 0 0">We're also adding more integrations to make your work smoother, so watch this space.</p>
${mailButton(site, "Open Cadence")}
<p style="margin:20px 0 0;font-size:14px">We're glad to have you on the rhythm of work.</p>`,
    footer: "Sent once to welcome you to Cadence.",
  });
  const text = `Hi ${first},\n\nMeet Cadence, your new HR & work buddy. Clock in, share your daily update, apply for leave and find your payslips and documents in one place: ${site}\n\nCadence Buddy in Google Chat reminds you of everything. Install Cadence on your phone from your browser (iPhone: Share, Add to Home Screen; Android: menu, Install app). Found something not working? Use Raise an issue in Cadence.\n`;
  return { subject: "Meet Cadence, your new HR & work buddy", html, text };
}
