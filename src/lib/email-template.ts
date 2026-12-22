import { esc, siteUrl } from "./email";

// One look for every Cadence email: brand header, white card, one button, quiet footer.
// Inline styles and tables only, so it renders the same in Gmail, Outlook and phones.
// Colours are the brand kit: #B92D63 magenta, #17151B charcoal, #6D6670 muted, #F8F6F9 surface.

export const MAIL = { brand: "#b92d63", fg: "#17151b", muted: "#6d6670", line: "#e5dde5", surface: "#f8f6f9" };
// Dark theme (the app default). Matches inline colours by value, so every helper and the report
// switch together in clients that support prefers-color-scheme (Apple Mail, iOS, Outlook.com, Gmail app).
const dk = { bg: "#100e13", card: "#1c1a21", fg: "#f4f1f5", muted: "#a59da9", line: "#34303a", subtle: "#27242d", brand: "#e0558a" };
const DARK_CSS = `.logo-d{display:none}@media (prefers-color-scheme:dark){
body,.m-bg{background:${dk.bg} !important}
.m-card{background:${dk.card} !important;border-color:${dk.line} !important}
.logo-l{display:none !important}.logo-d{display:block !important}
[style*="color:#17151b"]{color:${dk.fg} !important}
[style*="color:#6d6670"]{color:${dk.muted} !important}
[style*="color:#b92d63"]{color:${dk.brand} !important}
[style*="color:#dc2626"]{color:#f87171 !important}
div[style*="background:#f8f6f9"]{background:${dk.subtle} !important}
[style*="border-top:1px solid #e5dde5"]{border-top-color:${dk.line} !important}
}`;
const font = "font-family:Geist,'Segoe UI',Arial,Helvetica,sans-serif;";

export function mailButton(href: string, label: string) {
  return `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px 0 0"><tr><td style="background:${MAIL.brand};border-radius:8px"><a href="${href}" style="${font}display:inline-block;padding:12px 22px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none">${esc(label)}</a></td></tr></table>`;
}

/** A big number with a caption, used for counts. Card only: mailStats places it with a real gap around it. */
export function mailStat(value: string, caption: string) {
  return `<div style="padding:14px 16px;background:${MAIL.surface};border-radius:10px"><div style="${font}font-size:28px;font-weight:700;color:${MAIL.fg};line-height:1.1">${esc(value)}</div><div style="${font}margin-top:4px;font-size:13px;color:${MAIL.muted}">${esc(caption)}</div></div>`;
}

/** Two cards per row. The gap is padding on the cells (not a spacer cell), so mail apps keep it. */
export function mailStats(cells: string[]) {
  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += 2) {
    rows.push(
      `<tr><td width="50%" valign="top" style="padding:0 8px 16px 0">${cells[i]}</td><td width="50%" valign="top" style="padding:0 0 16px 8px">${cells[i + 1] ?? ""}</td></tr>`,
    );
  }
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:20px 0 0;border-collapse:separate">${rows.join("")}</table>`;
}

/** Rows with a coloured dot, a title and an optional detail line. */
export function mailRows(items: { title: string; detail?: string; tone?: "good" | "warn" | "bad" | "info" }[]) {
  const dot = { good: "#16a34a", warn: "#d97706", bad: "#dc2626", info: MAIL.brand };
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:16px 0 0">${items
    .map(
      (i) => `<tr><td style="width:18px;padding:11px 0;border-top:1px solid ${MAIL.line};vertical-align:top"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${dot[i.tone ?? "info"]};margin-top:7px"></span></td><td style="${font}padding:10px 0;border-top:1px solid ${MAIL.line};font-size:15px;line-height:1.5;color:${MAIL.fg}">${esc(i.title)}${i.detail ? `<br><span style="font-size:13px;color:${MAIL.muted}">${esc(i.detail)}</span>` : ""}</td></tr>`,
    )
    .join("")}</table>`;
}

type Layout = {
  /** Hidden preview line shown beside the subject in inboxes. */
  preheader: string;
  eyebrow?: string;
  title: string;
  /** Pre-built HTML for the body (use esc() on any text). */
  body: string;
  footer?: string;
  /** Card width in px. Default 540. */
  width?: number;
  /** Pre-built HTML shown full-width at the top of the card, under the accent bar (e.g. an animated banner). */
  hero?: string;
};

export function mailLayout({ preheader, eyebrow, title, body, footer, width = 540, hero }: Layout) {
  const site = siteUrl();
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><style>${DARK_CSS}</style><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${MAIL.surface}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="m-bg" style="background:${MAIL.surface}"><tr><td align="center" style="padding:28px 14px">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:${width}px">
    <tr><td style="padding:0 4px 16px"><a href="${site}"><img class="logo-l" src="${site}/email/cadence-logo.png" width="132" height="44" alt="Cadence" style="display:block;border:0;outline:none"><img class="logo-d" src="${site}/email/cadence-logo-dark.png" width="132" height="44" alt="Cadence" style="display:none;border:0;outline:none"></a></td></tr>
    <tr><td class="m-card" style="background:#ffffff;border:1px solid ${MAIL.line};border-radius:14px;overflow:hidden">
      <div style="height:4px;background:${MAIL.brand};line-height:4px;font-size:0">&nbsp;</div>
      ${hero ?? ""}
      <div style="padding:28px 28px 30px">
        ${eyebrow ? `<div style="${font}font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:${MAIL.brand}">${esc(eyebrow)}</div>` : ""}
        <h1 style="${font}margin:${eyebrow ? "8px" : "0"} 0 0;font-size:22px;line-height:1.3;font-weight:700;color:${MAIL.fg}">${esc(title)}</h1>
        <div style="${font}margin-top:12px;font-size:15px;line-height:1.6;color:${MAIL.fg}">${body}</div>
      </div>
    </td></tr>
    <tr><td style="${font}padding:16px 8px 0;font-size:12px;line-height:1.6;color:${MAIL.muted};text-align:center">${footer ?? "Sent by Cadence · The rhythm of work."}<br><a href="${site}/settings" style="color:${MAIL.muted}">Email settings</a> · <a href="${site}" style="color:${MAIL.muted}">Open Cadence</a></td></tr>
  </table>
</td></tr></table></body></html>`;
}
