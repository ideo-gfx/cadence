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
