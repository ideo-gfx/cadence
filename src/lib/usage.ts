// Usage tracking (IP-95). One list of what is NEVER tracked, used by the browser and the server.

/** Screens that are never tracked at all: pay, HR, reviews, documents, sign-in, settings and ticket text. */
export const UNTRACKED_PREFIXES = [
  "/payroll",
  "/pip",
  "/performance",
  "/hr",
  "/people",
  "/documents",
  "/settings",
  "/tickets",
  "/cpin",
  "/welcome",
  "/login",
  "/usage",
  "/access",
];

export function isTrackable(path: string): boolean {
  const p = path.split("?")[0];
  return p.startsWith("/") && !UNTRACKED_PREFIXES.some((u) => p === u || p.startsWith(`${u}/`));
}

/** BA, GA or a local build. Keeps the two live apps' data apart. */
export function usageEnv(): "ba" | "ga" | "dev" {
  const v = process.env.VERCEL_ENV;
  return v === "production" ? "ga" : v === "preview" ? "ba" : "dev";
}

export const SCREEN_NAMES: Record<string, string> = {
  "/home": "Home",
  "/entry": "Today (timesheet)",
  "/checkin": "Check-in",
  "/leave": "Leave",
  "/reports": "Reports",
  "/team": "Team",
  "/insights": "Insights",
  "/attendance": "Attendance",
  "/billing": "Billing",
  "/projects": "Projects",
  "/project-review": "Project review",
};

/** Who may open the Usage page: admins, leadership, and the platform owner by email. */
export const USAGE_OWNER_EMAIL = "akshay.p@ideogfx.com";
export function canSeeUsage(p: { is_admin: boolean; role: string; email: string }): boolean {
  return p.is_admin || p.role === "executive" || p.email.toLowerCase() === USAGE_OWNER_EMAIL;
}
