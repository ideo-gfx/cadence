// Audit log (IP-21). Who changed what. Entries are written by database triggers (migration 0043);
// pay, bank details and free text are never stored, only "these fields changed".

export const AUDIT_OWNER_EMAIL = "akshay.p@ideogfx.com";

type Who = { is_admin: boolean; is_hr: boolean; role: string; email: string };

/** Admins, leadership and the platform owner see everything. */
export function seesAllAudit(p: Who): boolean {
  return p.is_admin || p.role === "executive" || p.email.toLowerCase() === AUDIT_OWNER_EMAIL;
}
/** HR sees people, leave and document entries only (enforced by row-level security as well). */
export function canSeeAudit(p: Who): boolean {
  return seesAllAudit(p) || p.is_hr;
}

export const AUDIT_CATEGORIES: [string, string][] = [
  ["people", "People & access"],
  ["leave", "Leave"],
  ["timesheets", "Timesheets"],
  ["attendance", "Attendance"],
  ["projects", "Projects"],
  ["settings", "Settings"],
  ["payroll", "Payroll"],
  ["documents", "Documents"],
  ["tickets", "Tickets"],
  ["pip", "PIP"],
  ["performance", "Performance"],
];
export const HR_AUDIT_CATEGORIES = ["people", "leave", "documents"];

export type AuditChange = { field: string; from?: unknown; to?: unknown; hidden?: boolean };
export type AuditEntry = {
  id: number;
  created_at: string;
  actor_id: string | null;
  actor_name: string;
  category: string;
  action: string;
  record_type: string;
  subject_id: string | null;
  subject_name: string | null;
  label: string;
  changes: AuditChange[];
};
export const AUDIT_COLUMNS = "id, created_at, actor_id, actor_name, category, action, record_type, subject_id, subject_name, label, changes";

export type Tone = "ok" | "warn" | "bad" | "info" | "brand";

const FIELDS: Record<string, string> = {
  role: "Role", is_admin: "Admin access", is_hr: "HR access", is_intern: "Intern", active: "Active", manager_id: "Manager",
  can_manage_projects: "Can manage projects", full_name: "name", employee_code: "employee ID", designation: "designation",
  joined_on: "joining date", last_working_day: "last working day", state: "Status", status: "Status", starts_on: "From", ends_on: "To",
  days: "Days", leave_type: "Leave type", reason: "reason", kind: "Type", name: "Name", lead_id: "Project lead", client_id: "Client",
  billing_type: "Billing type", budget_hours: "Budget hours", budget_amount: "budget amount", rate: "rate", holiday_date: "Date",
  office_name: "Office", shift_start: "Shift start", shift_end: "Shift end", grace_min: "Grace (min)", radius_m: "Radius (m)",
  office_lat: "office location", office_lng: "office location", annual_amount: "amount", account_holder: "account holder",
  account_number: "account number", bank_name: "bank", ifsc: "IFSC", branch: "branch", account_type: "account type",
  working_days: "working days", lop_days: "loss-of-pay days", earnings: "earnings", deductions: "deductions", gross: "gross",
  total_deduction: "deductions total", net: "net pay", disbursed_at: "payment status", doc_type: "Type", title: "Title",
  expiry_on: "Expiry", storage_path: "file", file_name: "file", assignee_id: "Assignee", start_date: "Start", end_date: "End",
  delegate_id: "Delegate", slot: "Document", hr_note: "note", ideo_ctc: "CTC", ctc: "CTC", first_company: "first company", company: "company", year: "year", org: "institution", note: "note", decision_note: "note", review_note: "note",
};
export const fieldLabel = (f: string) => FIELDS[f] ?? f.replace(/_/g, " ");

export function fmtValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "none";
  if (v === true) return "Yes";
  if (v === false) return "No";
  const s = String(v);
  if (/^[a-z_]+$/.test(s)) return s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");
  return s;
}

const ACCESS_FIELDS = ["role", "is_admin", "is_hr", "is_intern", "can_manage_projects", "manager_id"];

const NAMES: Record<string, [string, Tone]> = {
  person_created: ["Person added", "ok"],
  person_deleted: ["Person deleted", "bad"],
  profile_change_created: ["Profile change asked", "brand"],
  profile_change_approved: ["Profile change approved", "ok"],
  profile_change_declined: ["Profile change declined", "warn"],
  profile_change_cancelled: ["Profile change cancelled", "warn"],
  delegate_created: ["Backup approver set", "brand"],
  delegate_updated: ["Backup approver changed", "brand"],
  delegate_deleted: ["Backup approver removed", "brand"],
  leave_created: ["Leave requested", "brand"],
  leave_approved: ["Leave approved", "ok"],
  leave_declined: ["Leave declined", "warn"],
  leave_cancelled: ["Leave cancelled", "warn"],
  leave_updated: ["Leave changed", "brand"],
  leave_balance_adjusted: ["Leave balance adjusted", "info"],
  timesheet_approved: ["Timesheet approved", "ok"],
  timesheet_returned: ["Sent back", "warn"],
  regularisation_approved: ["Attendance fix approved", "ok"],
  regularisation_declined: ["Attendance fix declined", "warn"],
  regularisation_cancelled: ["Attendance fix cancelled", "warn"],
  project_created: ["Project added", "ok"],
  project_updated: ["Project edited", "brand"],
  project_billing_created: ["Billing set up", "brand"],
  project_billing_updated: ["Billing edited", "brand"],
  client_created: ["Client added", "ok"],
  client_updated: ["Client edited", "brand"],
  holiday_created: ["Holiday added", "ok"],
  holiday_updated: ["Holiday edited", "brand"],
  holiday_deleted: ["Holiday removed", "bad"],
  attendance_settings_updated: ["Office hours edited", "brand"],
  document_created: ["Document uploaded", "info"],
  document_updated: ["Document edited", "info"],
  document_deleted: ["Document deleted", "bad"],
  document_viewed: ["Document viewed", "info"],
  joining_form_sent: ["Joining form sent", "brand"],
  joining_form_draft: ["Joining form started", "brand"],
  joining_form_submitted: ["Joining form submitted", "brand"],
  joining_form_returned: ["Joining form sent back", "warn"],
  joining_form_updated: ["Joining form edited", "brand"],
  joining_company_updated: ["Previous job edited", "brand"],
  joining_company_deleted: ["Previous job removed", "bad"],
  joining_item_created: ["Joining file added", "info"],
  joining_item_draft: ["Joining file changed", "info"],
  joining_item_updated: ["Joining file changed", "info"],
  joining_item_submitted: ["Joining file submitted", "info"],
  joining_item_verified: ["Joining file verified", "ok"],
  joining_item_returned: ["Joining file sent back", "warn"],
  joining_item_deleted: ["Joining file removed", "bad"],
  bgv_not_started: ["Verification reset", "warn"],
  bgv_in_progress: ["Verification started", "brand"],
  bgv_success: ["Verification passed", "ok"],
  bgv_failed: ["Verification failed", "bad"],
  bgv_updated: ["Verification note edited", "brand"],
  ticket_in_progress: ["Ticket picked up", "brand"],
  ticket_resolved: ["Ticket resolved", "ok"],
  ticket_open: ["Ticket reopened", "warn"],
  ticket_updated: ["Ticket changed", "brand"],
  pip_created: ["PIP created", "warn"],
  pip_updated: ["PIP edited", "brand"],
};

export function describe(e: Pick<AuditEntry, "action" | "changes">): { label: string; tone: Tone } {
  if (e.action === "person_updated") {
    const ch = e.changes ?? [];
    const active = ch.find((c) => c.field === "active");
    if (active) return active.to === false ? { label: "Deactivated", tone: "bad" } : { label: "Reactivated", tone: "ok" };
    if (ch.some((c) => c.field === "role")) return { label: "Role changed", tone: "brand" };
    if (ch.some((c) => ACCESS_FIELDS.includes(c.field))) return { label: "Access changed", tone: "brand" };
    return { label: "Profile updated", tone: "brand" };
  }
  if (e.action.startsWith("pay_item_") || e.action.startsWith("bank_details_") || e.action.startsWith("payslip_")) {
    const what = e.action.startsWith("bank_details_") ? "Bank details" : e.action.startsWith("payslip_") ? "Payslip" : "Pay";
    const verb = e.action.endsWith("_created") ? "added" : e.action.endsWith("_deleted") ? "removed" : "edited";
    return { label: `${what} ${verb}`, tone: "info" };
  }
  const hit = NAMES[e.action];
  if (hit) return { label: hit[0], tone: hit[1] };
  const m = /^pip_(.+)$/.exec(e.action);
  if (m) return { label: `PIP ${m[1].replace(/_/g, " ")}`, tone: "warn" };
  const t = e.action.replace(/_/g, " ");
  return { label: t.charAt(0).toUpperCase() + t.slice(1), tone: "brand" };
}

/** A plain-text line for each change, used by the page and the CSV export. */
export function changeLines(changes: AuditChange[]): { text: string; hidden: boolean }[] {
  const out: { text: string; hidden: boolean }[] = [];
  const hidden = [...new Set((changes ?? []).filter((c) => c.hidden).map((c) => fieldLabel(c.field)))];
  for (const c of changes ?? []) {
    if (c.hidden) continue;
    out.push({ text: `${fieldLabel(c.field)}: ${fmtValue(c.from)} → ${fmtValue(c.to)}`, hidden: false });
  }
  if (hidden.length) out.push({ text: `Changed: ${hidden.join(", ")} · values hidden`, hidden: true });
  return out;
}

export const AUDIT_PAGE_SIZE = 50;

export type AuditFilters = { cat?: string; days?: string; person?: string };

export function sinceFor(days?: string): string | null {
  const n = days === "1" ? 1 : days === "30" ? 30 : days === "90" ? 90 : days === "all" ? 0 : 7;
  return n ? new Date(Date.now() - n * 86400000).toISOString() : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s?: string) => !!s && UUID.test(s);

export function whenText(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).format(new Date(iso));
}

export function recordText(e: Pick<AuditEntry, "subject_name" | "label">): string {
  return [e.subject_name, e.label].filter((x) => x && x.trim()).join(" · ");
}
