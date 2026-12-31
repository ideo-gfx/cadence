"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { NAV_COOKIE } from "./navCookie";
import { NEWYEAR_COOKIE, NEWYEAR_SEEN_COOKIE } from "@/lib/newyear";
import { NewYearIntro } from "./NewYearIntro";
import { Badge, Icon, Logo, RhythmMark, cx, type IconName } from "./ui";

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
  | "expenses"
  | "billing"
  | "documents"
  | "pip"
  | "tickets"
  | "announcements"
  | "orgchart"
  | "assets"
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
  tickets: "life-buoy",
  announcements: "megaphone",
  orgchart: "network",
  assets: "laptop",
  projects: "folder-kanban",
  access: "shield-check",
  people: "user",
  hr: "id-card",
  documents: "files",
  billing: "receipt-text",
  payroll: "wallet",
  expenses: "hand-coins",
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
  newYear,
}: {
  sections: NavSection[];
  account: Account;
  initiallyCollapsed?: boolean;
  newYear?: "on" | "off";
}) {
  const router = useRouter();
  const [nyOn, setNyOn] = useState(newYear !== "off");
  // Switching the theme plays the dark opening (or a short goodbye) over the page while Home reloads underneath.
  const [playing, setPlaying] = useState<null | { mode: "on" | "off"; n: number }>(null);
  const toggleNewYear = () => {
    const next = !nyOn;
    setNyOn(next);
    document.cookie = `${NEWYEAR_COOKIE}=${next ? "on" : "off"}; path=/; max-age=1209600; samesite=lax`;
    // Mark the opening as seen so the server doesn't play it a second time.
    document.cookie = `${NEWYEAR_SEEN_COOKIE}=1; path=/; max-age=1209600; samesite=lax`;
    setPlaying({ mode: next ? "on" : "off", n: Date.now() });
    window.setTimeout(() => setPlaying(null), next ? 4900 : 1900);
    if (pathname === "/home") router.refresh();
    else router.push("/home");
  };
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const pathname = usePathname();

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
      {playing && <NewYearIntro key={playing.n} mode={playing.mode} />}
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
          "group/nav fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-line-subtle bg-surface transition-[transform,width,box-shadow] duration-300 ease-[cubic-bezier(0.2,0,0,1)] lg:z-10 lg:translate-x-0",
          // Collapsed: a narrow rail that glides open over the page while the pointer is on it.
          collapsed ? "lg:w-16 lg:hover:w-60 lg:hover:shadow-meld-lg" : "lg:w-60",
          open ? "translate-x-0 shadow-meld-lg" : "-translate-x-full",
        )}
      >
        <div className="flex h-16 shrink-0 items-center justify-between overflow-hidden px-5 lg:px-[17px]">
          <Link
            href="/"
            title="Cadence"
            className="rounded-md text-lg outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <span className="inline-flex items-center gap-[0.4em] font-bold tracking-[-0.03em] text-fg">
              <RhythmMark />
              <span className={cx("whitespace-nowrap", fade(collapsed))}>Cadence</span>
            </span>
          </Link>
          <button
            type="button"
            onClick={toggle}
            aria-label={collapsed ? "Keep menu open" : "Collapse menu"}
            title={collapsed ? "Keep menu open (Ctrl+B)" : "Collapse menu (Ctrl+B)"}
            className={cx(
              "-mr-2 hidden size-8 shrink-0 place-items-center rounded-lg text-muted outline-none hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-focus lg:grid",
              collapsed && "lg:pointer-events-none lg:opacity-0 lg:transition-opacity lg:group-hover/nav:pointer-events-auto lg:group-hover/nav:opacity-100 lg:group-hover/nav:delay-150",
            )}
          >
            <Icon name={collapsed ? "panel-left-open" : "panel-left-close"} />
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

        <nav aria-label="Main" className="flex-1 space-y-5 overflow-y-auto overflow-x-hidden px-3 py-2">
          {sections.map((s, i) => (
            <div
              key={s.label ?? i}
              className={cx(
                i > 0 && "border-t border-transparent transition-[padding,border-color] duration-300",
                i > 0 && collapsed && "lg:border-line-subtle lg:pt-4 lg:group-hover/nav:border-transparent lg:group-hover/nav:pt-0",
              )}
            >
              {s.label && (
                <p
                  className={cx(
                    "mb-1 max-h-6 overflow-hidden whitespace-nowrap px-3 text-2xs font-semibold uppercase tracking-wide text-muted transition-[opacity,max-height,margin] duration-300",
                    collapsed && "lg:mb-0 lg:max-h-0 lg:opacity-0 lg:group-hover/nav:mb-1 lg:group-hover/nav:max-h-6 lg:group-hover/nav:opacity-100",
                  )}
                >
                  {s.label}
                </p>
              )}
              <ul className="space-y-0.5">
                {s.items.map((item) => (
                  <li key={item.href + item.label}>
                    <SideLink href={item.href} icon={item.icon} active={pathname === item.href || ((item.href === "/tickets" || item.href === "/expenses") && pathname.startsWith(item.href))} collapsed={collapsed}>
                      {item.label}
                    </SideLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="shrink-0 overflow-hidden border-t border-line-subtle px-3 py-3">
          <div className="flex items-center gap-3 px-[2px] lg:px-[2px]">
            <span
              aria-hidden
              className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-light text-sm font-semibold text-brand-fg"
            >
              {initials(account.name)}
            </span>
            <div className={cx("min-w-0 flex-1", fade(collapsed))}>
              <p className="truncate text-sm font-medium text-fg">{account.name}</p>
              <p className="truncate text-xs text-muted">{account.email}</p>
            </div>
          </div>
          <div
            className={cx(
              "mt-2 max-h-8 overflow-hidden px-[2px] transition-[opacity,max-height,margin] duration-300",
              collapsed && "lg:mt-0 lg:max-h-0 lg:opacity-0 lg:group-hover/nav:mt-2 lg:group-hover/nav:max-h-8 lg:group-hover/nav:opacity-100",
            )}
          >
            <Badge tone="primary" className="max-w-full overflow-hidden text-ellipsis whitespace-nowrap" title={account.role}>
              {account.role}
            </Badge>
          </div>
          {newYear && (
            <button
              type="button"
              onClick={toggleNewYear}
              role="switch"
              aria-checked={nyOn}
              title={nyOn ? "Turn off the New Year theme" : "Turn on the New Year theme"}
              className="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-fg-secondary outline-none transition-colors hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-focus lg:px-[10px]"
            >
              <span aria-hidden className="grid size-5 shrink-0 place-items-center text-base leading-none" style={{ color: "#e8c872" }}>✦</span>
              <span className={cx("flex flex-1 items-center justify-between gap-2 truncate", fade(collapsed))}>
                <span className="truncate">New Year theme</span>
                <span className={cx("rounded-full px-2 py-0.5 text-2xs font-semibold", nyOn ? "bg-primary-light text-brand-fg" : "bg-subtle text-muted")}>{nyOn ? "On" : "Off"}</span>
              </span>
            </button>
          )}
          <form action="/auth/signout" method="post" className="mt-1">
            <button
              aria-label="Sign out"
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-fg-secondary outline-none transition-colors hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-focus lg:px-[10px]"
            >
              <Icon name="log-out" className="text-muted" />
              <span className={cx("truncate", fade(collapsed))}>Sign out</span>
            </button>
          </form>
        </div>
      </aside>
    </>
  );
}

/** Labels of a collapsed rail stay in place and fade in once the rail has started to open. */
function fade(collapsed: boolean) {
  return collapsed
    ? "transition-opacity duration-150 lg:opacity-0 lg:group-hover/nav:opacity-100 lg:group-hover/nav:delay-150"
    : "";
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
      aria-label={collapsed ? children : undefined}
      className={cx(
        "relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-100 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus active:scale-[0.98] lg:px-[10px]",
        active ? "bg-primary-light text-brand-fg" : "text-fg-secondary hover:bg-hover hover:text-fg",
      )}
    >
      <Icon name={NAV_ICONS[icon]} className={active ? "text-brand-fg" : "text-muted"} />
      <span className={cx("truncate", fade(collapsed))}>{children}</span>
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
        collapsed && "lg:absolute lg:right-1 lg:top-1 lg:group-hover/nav:static",
        pending ? "animate-pulse opacity-100" : "opacity-0",
      )}
    />
  );
}

function initials(name: string) {
  const parts = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}
