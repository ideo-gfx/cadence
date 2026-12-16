"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { NAV_COOKIE } from "./navCookie";
import { Badge, Button, Icon, Logo, cx, type IconName } from "./ui";

export type NavIcon =
  | "home"
  | "today"
  | "team"
  | "reports"
  | "leave"
  | "insights"
  | "review"
  | "projects"
  | "access"
  | "people"
  | "attendance"
  | "hr"
  | "payroll"
  | "billing"
  | "documents"
  | "pip"
  | "settings";

/** Meld icon for each destination. */
const NAV_ICONS: Record<NavIcon, IconName> = {
  home: "house",
  today: "calendar",
  team: "users",
  reports: "file-text",
  leave: "umbrella",
  insights: "chart-column",
  attendance: "calendar-check",
  review: "square-check",
  pip: "trending-up",
  projects: "folder-kanban",
  access: "shield-check",
  people: "user",
  hr: "id-card",
  documents: "files",
  billing: "receipt-text",
  payroll: "wallet",
  settings: "settings",
};

export type NavSection = { label?: string; items: { href: string; label: string; icon: NavIcon }[] };

type Account = { name: string; email: string; role: string };


/**
 * The app's side navigation. A fixed rail on wide screens; on narrower ones a
 * top bar with a menu button that slides the same panel in from the left.
 */
export function SideNav({
  sections,
  account,
  initiallyCollapsed = false,
}: {
  sections: NavSection[];
  account: Account;
  initiallyCollapsed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const pathname = usePathname();
  // Collapsing only applies to the wide-screen rail; the phone drawer always shows labels.
  const c = collapsed ? "lg:hidden" : "";

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    document.getElementById("app-frame")?.setAttribute("data-nav", next ? "collapsed" : "expanded");
    document.cookie = `${NAV_COOKIE}=${next ? "collapsed" : "expanded"}; path=/; max-age=31536000; samesite=lax`;
  };

  // Ctrl+B / Cmd+B toggles the rail, like most editors.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Close the drawer after moving to another screen, and on Escape.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {/* Narrow screens: a slim top bar. */}
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line-subtle bg-page/85 px-4 backdrop-blur sm:px-6 lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          aria-expanded={open}
          aria-controls="side-nav"
          className="-ml-2 grid size-9 place-items-center rounded-lg text-fg-secondary outline-none hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-focus"
        >
          <Icon name="menu" />
        </button>
        <Link href="/" className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-focus">
          <Logo />
        </Link>
      </header>

      {/* Backdrop behind the drawer. */}
      <div
        aria-hidden
        onClick={() => setOpen(false)}
        className={cx(
          "fixed inset-0 z-30 bg-black/40 transition-opacity lg:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />

      <aside
        id="side-nav"
        className={cx(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-line-subtle bg-surface transition-[transform,width] duration-200 lg:z-10 lg:translate-x-0",
          collapsed ? "lg:w-16" : "lg:w-60",
          open ? "translate-x-0 shadow-xl" : "-translate-x-full",
        )}
      >
        <div className={cx("flex h-16 shrink-0 items-center justify-between px-5", collapsed && "lg:justify-center lg:px-0")}>
          <Link
            href="/"
            title="Cadence"
            className="rounded-md text-lg outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <Logo className={c} />
            {collapsed && <Logo markOnly className="hidden lg:inline-flex" />}
          </Link>
          <button
            type="button"
            onClick={toggle}
            aria-label="Collapse menu"
            title="Collapse menu (Ctrl+B)"
            className={cx(
              "-mr-2 hidden size-8 place-items-center rounded-lg text-muted outline-none hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-focus",
              !collapsed && "lg:grid",
            )}
          >
            <Icon name="panel-left-close" />
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close menu"
            className="-mr-2 grid size-9 place-items-center rounded-lg text-fg-secondary outline-none hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-focus lg:hidden"
          >
            <Icon name="x" />
          </button>
        </div>

        {collapsed && (
          <div className="hidden justify-center pb-2 lg:flex">
            <button
              type="button"
              onClick={toggle}
              aria-label="Expand menu"
              title="Expand menu (Ctrl+B)"
              className="grid size-8 place-items-center rounded-lg text-muted outline-none hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-focus"
            >
              <Icon name="panel-left-open" />
            </button>
          </div>
        )}

        <nav aria-label="Main" className={cx("flex-1 space-y-5 overflow-y-auto overflow-x-hidden px-3 py-2", collapsed && "lg:px-2")}>
          {sections.map((s, i) => (
            <div key={s.label ?? i} className={cx(collapsed && i > 0 && "lg:border-t lg:border-line-subtle lg:pt-4")}>
              {s.label && (
                <p className={cx("mb-1 px-3 text-2xs font-semibold uppercase tracking-wide text-muted", c)}>{s.label}</p>
              )}
              <ul className="space-y-0.5">
                {s.items.map((item) => (
                  <li key={item.href + item.label}>
                    <SideLink href={item.href} icon={item.icon} active={pathname === item.href} collapsed={collapsed}>
                      {item.label}
                    </SideLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className={cx("shrink-0 border-t border-line-subtle p-4", collapsed && "lg:px-2")}>
          <div className={cx("flex items-center gap-3", collapsed && "lg:flex-col lg:gap-2")}>
            <span
              aria-hidden
              title={collapsed ? `${account.name} · ${account.role}` : undefined}
              className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-light text-sm font-semibold text-brand-fg"
            >
              {initials(account.name)}
            </span>
            {collapsed && (
              <form action="/auth/signout" method="post" className="hidden lg:block">
                <button
                  aria-label="Sign out"
                  title="Sign out"
                  className="grid size-8 place-items-center rounded-lg text-muted outline-none hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-focus"
                >
                  <Icon name="log-out" />
                </button>
              </form>
            )}
            <div className={cx("min-w-0 flex-1", c)}>
              <p className="truncate text-sm font-medium text-fg">{account.name}</p>
              <p className="truncate text-xs text-muted">{account.email}</p>
            </div>
          </div>
          <div className={cx("mt-3 flex items-center justify-between gap-2", c)}>
            <Badge tone="primary" className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" title={account.role}>
              {account.role}
            </Badge>
            <form action="/auth/signout" method="post">
              <Button variant="ghost" size="sm">
                Sign out
              </Button>
            </form>
          </div>
        </div>
      </aside>
    </>
  );
}

function SideLink({
  href,
  icon,
  active,
  collapsed,
  children,
}: {
  href: string;
  icon: NavIcon;
  active: boolean;
  collapsed: boolean;
  children: string;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      title={collapsed ? children : undefined}
      aria-label={collapsed ? children : undefined}
      className={cx(
        "relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-100 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus active:scale-[0.98]",
        collapsed && "lg:justify-center lg:px-0",
        active ? "bg-primary-light text-brand-fg" : "text-fg-secondary hover:bg-hover hover:text-fg",
      )}
    >
      <Icon name={NAV_ICONS[icon]} className={active ? "text-brand-fg" : "text-muted"} />
      <span className={cx("truncate", collapsed && "lg:hidden")}>{children}</span>
      <Pending collapsed={collapsed} />
    </Link>
  );
}

/** A small pulse on the right of a link while its screen loads. */
function Pending({ collapsed }: { collapsed: boolean }) {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      className={cx(
        "ml-auto size-1.5 rounded-full bg-primary transition-opacity",
        collapsed && "lg:absolute lg:right-1 lg:top-1",
        pending ? "animate-pulse opacity-100" : "opacity-0",
      )}
    />
  );
}

function initials(name: string) {
  const parts = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}
