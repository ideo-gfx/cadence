import { canSeeAudit } from "@/lib/audit";
import { canSeeUsage } from "@/lib/usage";
import { canEditProjects, canManageLeave, canSeeAttendance, type Profile } from "@/lib/supabase/server";
import { hasGoals, seesCycles } from "@/lib/performance";
import { accessLabel, accessOf } from "@/lib/people";
import { SideNav, type NavSection } from "./SideNav";

const homeLabel = { employee: "Timesheets", manager: "Team", executive: "Reports" } as const;

/** The side navigation. Rendered once by the (app) layout so it doesn't reload between screens. */
export function AppHeader({ profile, collapsed = false, hasChecklist = false, newYear }: { profile: Profile; collapsed?: boolean; hasChecklist?: boolean; newYear?: "on" | "off" }) {
  const work: NavSection["items"] = [{ href: "/home", label: "Home", icon: "home" }];
  if (profile.role !== "executive") work.push({ href: "/entry", label: "Timesheets", icon: "today" });
  if (profile.role !== "employee")
    work.push({ href: profile.role === "manager" ? "/team" : "/reports", label: homeLabel[profile.role], icon: profile.role === "manager" ? "team" : "reports" });
  if (profile.role !== "manager" && (profile.is_admin || profile.role === "executive" || profile.backup_for.length > 0))
    work.push({ href: "/team", label: "Team", icon: "team" });
  if (profile.role !== "executive" && profile.is_admin) work.push({ href: "/reports", label: "Reports", icon: "reports" });
  work.push({ href: "/checkin", label: "Check-in", icon: "attendance" });
  work.push({ href: "/leave", label: "Leave", icon: "leave" });
  work.push({ href: "/payroll", label: "Payroll", icon: "payroll" });
  work.push({ href: "/expenses", label: "Expenses", icon: "expenses" });
  work.push({ href: "/documents", label: "Documents", icon: "documents" });
  if (hasChecklist) work.push({ href: "/my-checklist", label: "My checklist", icon: "review" });
  work.push({ href: "/announcements", label: "Announcements", icon: "announcements" });
  work.push({ href: "/org-chart", label: "Org chart", icon: "orgchart" });
  work.push({ href: "/assets", label: profile.is_admin || profile.is_hr ? "Assets" : "My assets", icon: "assets" });
  if (!profile.is_admin && profile.role !== "executive") work.push({ href: "/pip", label: "PIP & Review", icon: "pip" });
  if (profile.role === "executive") work.push({ href: "/pip/approvals", label: "PIP approvals", icon: "pip" });
  if (profile.role === "executive") work.push({ href: "/pip/concerns", label: "PIP concerns", icon: "pip" });

  if (hasGoals(profile)) work.push({ href: "/performance", label: "Performance", icon: "insights" });
  if (seesCycles(profile)) work.push({ href: "/performance/cycles", label: "Appraisal cycles", icon: "insights" });

  work.push({ href: "/tickets", label: "Support", icon: "tickets" });

  const review: NavSection["items"] = [];
  if (profile.role !== "employee" || profile.is_admin) review.push({ href: "/insights", label: "Insights", icon: "insights" });
  if (canSeeUsage(profile)) review.push({ href: "/usage", label: "Usage", icon: "insights" });
  if (canSeeAudit(profile)) review.push({ href: "/audit", label: "Audit log", icon: "access" });
  const hrDesk = canManageLeave(profile);
  if (!hrDesk && canSeeAttendance(profile)) review.push({ href: "/attendance", label: "Attendance", icon: "attendance" });
  if (profile.leads_projects) review.push({ href: "/project-review", label: "Project review", icon: "review" });

  const hr: NavSection["items"] = hrDesk
    ? [
        { href: "/hr", label: "HR summary", icon: "hr" },
        { href: "/attendance", label: "Attendance", icon: "attendance" },
        { href: "/onboarding", label: "Onboarding & exit", icon: "review" },
      ]
    : [];
  if (!hrDesk && (profile.role === "manager" || profile.role === "executive")) review.push({ href: "/onboarding", label: "Onboarding & exit", icon: "review" });

  review.push({ href: "/billing", label: profile.role === "employee" && !profile.is_admin && !profile.is_hr ? "Utilisation" : "Billing", icon: "billing" });

  const manage: NavSection["items"] = [];
  if (canEditProjects(profile)) manage.push({ href: "/projects", label: "Projects", icon: "projects" });
  if (profile.is_admin || profile.role === "manager") manage.push({ href: "/access", label: "Access", icon: "access" });
  if (profile.is_admin || profile.is_hr) manage.push({ href: "/people", label: "People", icon: "people" });

  const sections: NavSection[] = [
    { items: work },
    { label: "Review", items: review },
    { label: "HR", items: hr },
    { label: "Manage", items: manage },
    { items: [{ href: "/settings", label: "Settings", icon: "settings" as const }] },
  ].filter((s) => s.items.length > 0);

  return (
    <SideNav
      sections={sections}
      initiallyCollapsed={collapsed}
      newYear={newYear}
      account={{
        name: profile.full_name || profile.email,
        email: profile.email,
        role: accessLabel[accessOf(profile)],
      }}
    />
  );
}

/** A screen's title and body. The header comes from the (app) layout. */
export function AppShell({
  title,
  description,
  actions,
  children,
}: {
  /** Kept so screens can pass it; the header reads the profile itself. */
  profile?: Profile;
  title: string;
  description?: string;
  /** Buttons at the top right of the header, such as "Add new member". */
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main className="w-full px-4 pb-10 pt-4 sm:px-6 lg:px-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.01em] text-fg">{title}</h1>
          {description && <p className="mt-2 text-md text-fg-secondary">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      <div className="mt-8">{children}</div>
    </main>
  );
}
