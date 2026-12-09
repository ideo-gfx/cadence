import { canEditProjects, canManageLeave, canSeeAttendance, homeFor, type Profile } from "@/lib/supabase/server";
import { SideNav, type NavSection } from "./SideNav";

const roleLabel = { employee: "Employee", manager: "Manager", executive: "Leadership" } as const;
const homeLabel = { employee: "Today", manager: "Team", executive: "Reports" } as const;

/** The side navigation. Rendered once by the (app) layout so it doesn't reload between screens. */
export function AppHeader({ profile, collapsed = false }: { profile: Profile; collapsed?: boolean }) {
  const work: NavSection["items"] = [];
  if (profile.role !== "executive") work.push({ href: "/entry", label: "Today", icon: "today" });
  if (profile.role !== "employee")
    work.push({ href: homeFor[profile.role], label: homeLabel[profile.role], icon: profile.role === "manager" ? "team" : "reports" });
  if (profile.role !== "manager" && (profile.is_admin || profile.backup_for.length > 0))
    work.push({ href: "/team", label: "Team", icon: "team" });
  if (profile.role !== "executive" && profile.is_admin) work.push({ href: "/reports", label: "Reports", icon: "reports" });
  work.push({ href: "/leave", label: "Leave", icon: "leave" });

  const review: NavSection["items"] = [];
  if (profile.role !== "employee" || profile.is_admin) review.push({ href: "/insights", label: "Insights", icon: "insights" });
  const hrDesk = canManageLeave(profile);
  if (!hrDesk && canSeeAttendance(profile)) review.push({ href: "/attendance", label: "Attendance", icon: "attendance" });
  if (profile.leads_projects) review.push({ href: "/project-review", label: "Project review", icon: "review" });

  const hr: NavSection["items"] = hrDesk
    ? [
        { href: "/hr", label: "HR summary", icon: "hr" },
        { href: "/attendance", label: "Attendance", icon: "attendance" },
      ]
    : [];

  const manage: NavSection["items"] = [];
  if (canEditProjects(profile)) manage.push({ href: "/projects", label: "Projects", icon: "projects" });
  if (profile.is_admin || profile.role === "manager") manage.push({ href: "/access", label: "Access", icon: "access" });
  if (profile.is_admin || profile.is_hr) manage.push({ href: "/people", label: "People", icon: "people" });

  const sections: NavSection[] = [
    { items: work },
    { label: "Review", items: review },
    { label: "HR", items: hr },
    { label: "Manage", items: manage },
  ].filter((s) => s.items.length > 0);

  return (
    <SideNav
      sections={sections}
      initiallyCollapsed={collapsed}
      account={{
        name: profile.full_name || profile.email,
        email: profile.email,
        // The role, plus the access flags on top of it, e.g. "Manager · Admin · HR".
        role: [roleLabel[profile.role], profile.is_admin && "Admin", profile.is_hr && "HR"].filter(Boolean).join(" · "),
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
    <main className="w-full px-4 py-10 sm:px-6 lg:px-10">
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
