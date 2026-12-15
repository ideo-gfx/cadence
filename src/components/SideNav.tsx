"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { NAV_COOKIE } from "./navCookie";
import { Badge, Button, Logo, cx } from "./ui";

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
            <Icon name="collapse" />
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close menu"
            className="-mr-2 grid size-9 place-items-center rounded-lg text-fg-secondary outline-none hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-focus lg:hidden"
          >
            <Icon name="close" />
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
              <Icon name="expand" />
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
                  <Icon name="signout" />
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
      <Icon name={icon} className={active ? "text-brand-fg" : "text-muted"} />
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

const paths: Record<NavIcon | "menu" | "close" | "collapse" | "expand" | "signout", React.ReactNode> = {
  collapse: (
    <>
      <rect x="3.5" y="4" width="17" height="16" rx="2" />
      <path d="M9 4v16M15.5 10l-2 2 2 2" />
    </>
  ),
  expand: (
    <>
      <rect x="3.5" y="4" width="17" height="16" rx="2" />
      <path d="M9 4v16M13.5 10l2 2-2 2" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" />
    </>
  ),
  home: <path d="M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6" />,
  signout: <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10" />,
  today: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M8 3v4M16 3v4M3.5 10h17M8 14h3" />
    </>
  ),
  team: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.9 2.1 6.5 5.5" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.5 3.5 5.2" />
    </>
  ),
  reports: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </>
  ),
  leave: (
    <>
      <path d="M12 3a8 8 0 0 1 8 8H4a8 8 0 0 1 8-8z" />
      <path d="M12 11v8a2 2 0 0 1-4 0" />
    </>
  ),
  insights: <path d="M4 20V10M10 20V4M16 20v-7M21 20H3" />,
  attendance: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M8 3v4M16 3v4M3.5 10h17M8.5 15l2 2 4-4" />
    </>
  ),
  hr: (
    <>
      <rect x="3.5" y="6" width="17" height="14" rx="2" />
      <path d="M9 6V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V6" />
      <circle cx="12" cy="11.5" r="2" />
      <path d="M8.5 17c.5-1.6 1.8-2.5 3.5-2.5s3 .9 3.5 2.5" />
    </>
  ),
  documents: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h6" />
    </>
  ),
  pip: (
    <>
      <path d="M4 19V5" />
      <path d="M4 19h16" />
      <path d="m7 15 4-4 3 3 5-6" />
      <path d="M16 8h3v3" />
    </>
  ),
  billing: (
    <>
      <path d="M4 19V5" />
      <path d="M4 19h16" />
      <path d="M8 16v-5M12 16V8M16 16v-3" />
    </>
  ),
  payroll: (
    <>
      <rect x="3.5" y="6" width="17" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M7 9.5v.01M17 14.5v.01" />
    </>
  ),
  review: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
  projects: <path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />,
  access: (
    <>
      <path d="M12 3 4.5 6v5.5c0 4.4 3.2 8.2 7.5 9.5 4.3-1.3 7.5-5.1 7.5-9.5V6z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  people: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c.7-4 4-6.5 8-6.5s7.3 2.5 8 6.5" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
};

function Icon({ name, className }: { name: keyof typeof paths; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cx("size-5 shrink-0", className)}
    >
      {paths[name]}
    </svg>
  );
}
