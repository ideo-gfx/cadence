import { esc, siteUrl } from "./email";
import { mailButton, mailLayout, mailRows } from "./email-template";
import { FULL_NAME, checkInText, pipByline, pipTitle, type Pip, type PipDeliverable, type PipGoal } from "./pip";
import { dateLabel } from "./pip-pdf";

type Mail = { subject: string; html: string; text: string };
const link = () => `${siteUrl()}/pip`;
/** IDEO logo plus a "powered by Cadence" line, shown at the bottom of PIP emails. */
const footer = () =>
  `Confidential · PIP emails go only to the people involved.<br><span style="display:inline-block;margin-top:8px"><img src="${siteUrl()}/email/ideo-logo.png" width="16" height="16" alt="" style="vertical-align:middle;border:0;border-radius:4px"> IdeoGFX · powered by Cadence</span>`;

const summary = (pip: Pip, goals: PipGoal[], deliverables: PipDeliverable[]) => {
  const goalRows = mailRows(goals.map((g) => ({ title: g.text })));
  const delRows = mailRows(deliverables.map((d) => ({ title: d.name, detail: [d.description, d.due_date ? `Due ${dateLabel(d.due_date)}` : ""].filter(Boolean).join(" · ") })));
  return `<p style="margin:14px 0 0"><b>Plan:</b> ${esc(pipTitle(pip))}<br><b>Period:</b> ${esc(dateLabel(pip.start_date))} to ${esc(dateLabel(pip.end_date))} (final review ${esc(dateLabel(pip.end_date))})<br><b>Check-ins:</b> ${esc(checkInText(pip))}</p>
<p style="margin:18px 0 0;font-weight:600">Goals</p>${goalRows}<p style="margin:18px 0 0;font-weight:600">Deliverables</p>${delRows}`;
};
const plain = (pip: Pip, goals: PipGoal[], deliverables: PipDeliverable[]) =>
  [`Plan: ${pipTitle(pip)}`, `Period: ${dateLabel(pip.start_date)} to ${dateLabel(pip.end_date)}`, `Check-ins: ${checkInText(pip)}`, "Goals:", ...goals.map((g) => `- ${g.text}`), "Deliverables:",
    ...deliverables.map((d) => `- ${d.name}${d.due_date ? ` (due ${dateLabel(d.due_date)})` : ""}${d.description ? `: ${d.description}` : ""}`)].join("\n");

/** To the employee when the manager creates the plan: please review and accept. */
export function pipCreatedEmail(employee: string, manager: string, pip: Pip, goals: PipGoal[], deliverables: PipDeliverable[]): Mail {
  const subject = `Your ${FULL_NAME} is ready to review`;
  const html = mailLayout({
    preheader: `${manager} created your PIP. Please review and accept it in Cadence.`,
    eyebrow: "PIP & Review",
    title: "Your PIP is ready",
    body: `<p style="margin:0">Hi ${esc(employee.split(" ")[0])}, your manager ${esc(manager)} created a ${esc(FULL_NAME)} for you. A PIP is a structured plan with clear goals, deliverables and check-ins to help you grow. Please review it and accept it in Cadence.</p>${summary(pip, goals, deliverables)}${mailButton(link(), "Review and accept my PIP")}`,
    footer: footer(),
  });
  return { subject, html, text: `Hi ${employee}, ${manager} created a ${FULL_NAME} for you. Review and accept it: ${link()}\n\n${plain(pip, goals, deliverables)}` };
}

/** To the employee, manager, HR and leadership when the employee accepts. The signed PDF is attached. */
export function pipAcceptedEmail(employeeName: string, employeeRole: string | null, manager: { full_name: string; designation?: string | null } | null, leaders: { full_name: string; designation?: string | null }[], pip: Pip, goals: PipGoal[], deliverables: PipDeliverable[], acceptedOn: string): Mail {
  const subject = `PIP accepted: ${employeeName} · ${pipTitle(pip)}`;
  const html = mailLayout({
    preheader: `${employeeName} accepted the PIP. The plan is active and the signed agreement is attached.`,
    eyebrow: "PIP & Review",
    title: "PIP accepted and on track",
    body: `<p style="margin:0">${esc(employeeName)}${employeeRole ? ` (${esc(employeeRole)})` : ""} accepted the ${esc(FULL_NAME)} set by ${esc(pipByline(manager, leaders))} on ${esc(acceptedOn)}. The plan is now active. The digitally signed agreement is attached as a PDF.</p>${summary(pip, goals, deliverables)}${mailButton(`${siteUrl()}/pip/${pip.id}`, "Open PIP in Cadence")}`,
    footer: footer(),
  });
  return { subject, html, text: `${employeeName}${employeeRole ? ` (${employeeRole})` : ""} accepted the ${FULL_NAME} set by ${pipByline(manager, leaders)} on ${acceptedOn}. The signed agreement is attached.\n\n${plain(pip, goals, deliverables)}\n\n${siteUrl()}/pip/${pip.id}` };
}
