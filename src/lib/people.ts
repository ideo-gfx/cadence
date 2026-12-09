// Helpers for the People screen: how long someone has been here, and their status.

export type PersonStatus = "active" | "resigned" | "left";

/** Someone who is switched off has left. Someone with a last working day but still switched on is serving it. */
export function statusOf(p: { active: boolean; last_working_day?: string | null }): PersonStatus {
  if (!p.active) return "left";
  return p.last_working_day ? "resigned" : "active";
}

export const statusLabel: Record<PersonStatus, string> = {
  active: "Active",
  resigned: "Resigned",
  left: "Left",
};

/**
 * Time between two YYYY-MM-DD dates as "2y 3m", "7m" or "12d". For someone
 * who hasn't joined yet, null.
 */
export function tenure(from: string | null | undefined, to: string): string | null {
  if (!from || from > to) return null;
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  let months = (ty - fy) * 12 + (tm - fm);
  if (td < fd) months -= 1;
  if (months >= 12) {
    const y = Math.floor(months / 12);
    const m = months % 12;
    return m ? `${y}y ${m}m` : `${y}y`;
  }
  if (months >= 1) return `${months}m`;
  const days = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
  return days < 1 ? "new" : `${days}d`;
}

/** Tenure for the list: up to today, or up to the last working day once they've gone. */
export function tenureFor(
  p: { joined_on?: string | null; last_working_day?: string | null; active: boolean },
  today: string,
): string | null {
  const end = !p.active && p.last_working_day && p.last_working_day < today ? p.last_working_day : today;
  return tenure(p.joined_on, end);
}

// ---- Role types -------------------------------------------------------------
// The hierarchy, highest first: Admin, Leadership, HR, Manager, Employee, Intern.
// Underneath, Cadence keeps the base role (employee / manager / executive) and the
// flags (is_admin, is_hr, is_intern) that the database rules use, so each role type maps onto them.

export type AccessRole = "admin" | "executive" | "hr" | "manager" | "employee" | "intern";
export type BaseRole = "employee" | "manager" | "executive";

/** Highest first. This is also the order of the Role dropdown. */
export const ACCESS_ROLES: AccessRole[] = ["admin", "executive", "hr", "manager", "employee", "intern"];

export const accessLabel: Record<AccessRole, string> = {
  admin: "Admin",
  executive: "Leadership",
  hr: "HR",
  manager: "Manager",
  employee: "Employee",
  intern: "Intern",
};

type AccessFlags = { role: BaseRole; is_admin: boolean; is_hr?: boolean; is_intern?: boolean };

/** The role type shown for someone. Admin and HR come before their base role. */
export function accessOf(p: AccessFlags): AccessRole {
  if (p.is_admin) return "admin";
  if (p.role === "executive") return "executive";
  if (p.is_hr) return "hr";
  if (p.role === "manager") return "manager";
  if (p.is_intern) return "intern";
  return "employee";
}

/** Higher number = higher in the hierarchy. Matches profile_rank() in the database. */
export const RANK: Record<AccessRole, number> = { admin: 5, executive: 4, hr: 3, manager: 2, employee: 1, intern: 0 };
export const rankOf = (p: AccessFlags) => RANK[accessOf(p)];

/** Admins edit anyone. Everyone else only edits people below their own role. */
export function canEditPerson(actor: AccessFlags, target: AccessFlags) {
  return actor.is_admin || rankOf(actor) > rankOf(target);
}

/**
 * What to store for a chosen role type. Admin and HR people keep working as an
 * employee or manager (so they log days and can have a team); Leadership is its own base role.
 */
export function storeAccess(access: AccessRole, currentRole: BaseRole = "employee") {
  const working: BaseRole = currentRole === "executive" ? "employee" : currentRole;
  const off = { is_admin: false, is_hr: false, is_intern: false };
  switch (access) {
    case "admin":
      return { ...off, role: working, is_admin: true };
    case "hr":
      return { ...off, role: working, is_hr: true };
    case "executive":
      return { ...off, role: "executive" as BaseRole };
    case "manager":
      return { ...off, role: "manager" as BaseRole };
    case "intern":
      return { ...off, role: "employee" as BaseRole, is_intern: true };
    default:
      return { ...off, role: "employee" as BaseRole };
  }
}
