import Link from "next/link";
import { Badge, Card, Eyebrow, Icon } from "@/components/ui";
import { OFFICE_NAME, breakLabel, fmtTime, hm, modeLabel } from "@/lib/punches";
import type { HomeData, Kpi, Panel } from "@/lib/home";
import { WORKDAY_HOURS } from "@/lib/workday";
import { CheckInButton, MarkLocation } from "../checkin/forms";

const CONFETTI: [number, number, string][] = [
  [6, 18, "#d44784"], [14, 62, "#e8c872"], [22, 30, "#8ea5ff"], [31, 78, "#d44784"], [40, 14, "#e8c872"], [52, 70, "#8ea5ff"],
  [60, 24, "#d44784"], [68, 82, "#e8c872"], [76, 40, "#8ea5ff"], [84, 16, "#e8c872"], [91, 66, "#d44784"], [96, 34, "#e8c872"],
];
function Confetti() {
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 size-full opacity-30" preserveAspectRatio="none" viewBox="0 0 100 100">
      {CONFETTI.map(([x, y, c], i) => (
        <rect key={i} x={x} y={y} width={1.1} height={2.2} rx={0.3} fill={c} transform={`rotate(${(i * 47) % 180} ${x} ${y})`} />
      ))}
    </svg>
  );
}

const BULB_COLORS = ["#d44784", "#e8c872", "#8ea5ff", "#b92d63", "#ff8a5c"];
/** A string of twinkling lights along the top of the window (behind the side nav). */
export function NewYearLights() {
  return (
    <div aria-hidden className="ny-lights">
      {Array.from({ length: 40 }).map((_, i) => (
        <span key={i} className="ny-bulb" style={{ background: BULB_COLORS[i % 5], color: BULB_COLORS[i % 5], animationDelay: `${(i * 0.23) % 2}s`, marginTop: Math.round(Math.sin(i * 0.5) * 3 + 3) }} />
      ))}
    </div>
  );
}

export function NewYearBackdrop() {
  const burst = (cx: number, cy: number, r: number, color: string) => (
    <g stroke={color} strokeWidth="1" strokeLinecap="round" fill="none" opacity="0.35">
      {Array.from({ length: 14 }).map((_, i) => {
        const a = (i / 14) * Math.PI * 2;
        return <line key={i} x1={cx + Math.cos(a) * r * 0.45} y1={cy + Math.sin(a) * r * 0.45} x2={cx + Math.cos(a) * r} y2={cy + Math.sin(a) * r} />;
      })}
    </g>
  );
  return (
    <div aria-hidden className="ny-glow pointer-events-none absolute inset-x-0 -top-28 h-80 overflow-hidden">
      <svg className="absolute right-0 top-0 h-full w-[60%]" viewBox="0 0 300 120" preserveAspectRatio="xMaxYMin slice">
        {burst(185, 50, 36, "#d44784")}{burst(120, 62, 22, "#e8c872")}{burst(235, 40, 18, "#8ea5ff")}
      </svg>
      {[[8, 30], [30, 20], [58, 36], [76, 18], [92, 42]].map(([x, y], i) => (
        <span key={i} className="ny-spark" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * 0.4}s`, color: i % 2 ? "#e8c872" : "#f2a0c0" }}>✦</span>
      ))}
      <svg className="ny-slow-burst" style={{ right: "6%", top: "28%" }} width="150" height="150" viewBox="-50 -50 100 100">
        {Array.from({ length: 24 }).map((_, i) => {
          const a = (i / 24) * Math.PI * 2;
          const r = i % 2 ? 40 : 50;
          return <line key={i} x1={Math.cos(a) * 17} y1={Math.sin(a) * 17} x2={Math.cos(a) * r} y2={Math.sin(a) * r} stroke="#e8c872" strokeWidth="1.6" strokeLinecap="round" />;
        })}
        <circle r="2" fill="#e8c872" />
      </svg>
      <svg className="absolute inset-0 size-full opacity-60" preserveAspectRatio="none" viewBox="0 0 100 50">
        {CONFETTI.map(([x, y, c], i) => (
          <rect key={i} x={x} y={y / 2} width={0.7} height={1.6} rx={0.2} fill={c} transform={`rotate(${(i * 47) % 180} ${x} ${y / 2})`} />
        ))}
      </svg>
    </div>
  );
}

function KpiCard({ k }: { k: Kpi }) {
  return (
    <Link href={k.href} className="block">
      <Card className="h-full p-4 transition-colors hover:border-line-interactive">
        <Eyebrow>{k.label}</Eyebrow>
        <p className="mt-2 text-2xl font-semibold tracking-tight text-fg">{k.value}</p>
        {k.progress != null && (
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-subtle">
            <div className="kpi-bar h-full rounded-full bg-primary" style={{ width: `${Math.min(100, k.progress)}%` }} />
          </div>
        )}
        <div className="mt-2 flex items-start justify-between gap-2 text-xs text-muted">
          <span>{k.note}</span>
          {k.tag && <Badge tone="warning">{k.tag}</Badge>}
          {!k.tag && k.tone === "ok" && <Badge tone="success">Clear</Badge>}
          {!k.tag && k.tone === "warn" && <Badge tone="warning">Action</Badge>}
        </div>
        {k.delta && <p className={`mt-1.5 text-xs ${k.delta.good ? "text-success" : "text-danger"}`}>{k.delta.text}</p>}
      </Card>
    </Link>
  );
}

const weekTone = { success: "text-success", info: "text-info", secondary: "text-secondary", warning: "text-warning", danger: "text-danger", neutral: "text-muted" } as const;

function PanelHead({ title, link }: { title: string; link?: { label: string; href: string } }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <Eyebrow>{title}</Eyebrow>
      {link && (
        <Link href={link.href} className="text-xs text-brand-fg hover:underline">
          {link.label}<Icon name="arrow-right" size={16} className="ml-1 inline align-[-3px]" />
        </Link>
      )}
    </div>
  );
}

/** Colour edge, icon and button label for an attention row, from where it leads. */
function attentionStyle(href: string, text: string) {
  if (/budget|late check-in/i.test(text)) return { bar: "bg-danger", icon: "clock" as const, action: "Open" };
  if (href.startsWith("/leave")) return { bar: "bg-warning", icon: "umbrella" as const, action: "Review" };
  if (href.startsWith("/checkin")) return { bar: "bg-warning", icon: "calendar-check" as const, action: /checked in yet/.test(text) ? "Check in" : "Review" };
  if (href.startsWith("/entry")) return { bar: "bg-primary", icon: "square-check" as const, action: "Fix" };
  if (href.startsWith("/team") || href.startsWith("/attendance")) return { bar: "bg-primary", icon: "square-check" as const, action: "Review" };
  return { bar: "bg-primary", icon: "users" as const, action: "Open" };
}

function PanelCard({ p }: { p: Panel }) {
  if (p.kind === "list") {
    const shown = p.rows.slice(0, 4);
    const more = p.rows.length - shown.length;
    return (
      <Card className="p-5">
        <div className="flex items-center justify-between">
          <Eyebrow>{p.title}</Eyebrow>
          {p.rows.length > 1 && <span className="text-xs text-muted">{p.rows.length} open</span>}
        </div>
        <ul className="mt-3 space-y-2">
          {shown.map((a, i) => {
            if (/^Nothing needs you/.test(a.text)) return <li key={a.text} className="py-2 text-sm text-muted">{a.text}</li>;
            const who = a.text.match(/^(\S+?)'s\s/)?.[1];
            const t = attentionStyle(a.href, a.text);
            return (
              <li key={a.text} className="relative flex items-center gap-3 overflow-hidden rounded-lg border border-line-subtle bg-page py-2.5 pl-4 pr-3">
                <span className={`absolute inset-y-0 left-0 w-1 ${t.bar}`} />
                {who ? (
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-light text-xs font-semibold text-brand-fg">{who.slice(0, 2).toUpperCase()}</span>
                ) : (
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-light text-brand-fg"><Icon name={t.icon} size={16} /></span>
                )}
                <p className="min-w-0 flex-1 text-sm font-medium text-fg">{a.text}</p>
                <Link
                  href={a.href}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${i === 0 ? "bg-primary text-white hover:opacity-90" : "border border-control-line text-fg hover:border-line-interactive"}`}
                >
                  {t.action}
                </Link>
              </li>
            );
          })}
          {p.rows.length === 0 && <li className="py-2 text-sm text-muted">{p.empty}</li>}
        </ul>
        {more > 0 && <p className="mt-3 text-xs text-muted">+{more} more</p>}
      </Card>
    );
  }
  if (p.kind === "people") {
    return (
      <Card className="p-5">
        <PanelHead title={p.title} link={p.link} />
        <ul className="divide-y divide-line-subtle">
          {p.rows.map((r, i) => (
            <li key={`${r.name}${i}`} className="flex items-center gap-3 py-2 text-sm">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-light text-2xs font-semibold text-brand-fg">{r.name.slice(0, 2).toUpperCase()}</span>
              <span className="min-w-0 flex-1 truncate text-fg">{r.name}</span>
              <Badge tone={r.tone}>{r.label}</Badge>
            </li>
          ))}
          {p.rows.length === 0 && <li className="py-2 text-sm text-muted">{p.empty}</li>}
        </ul>
      </Card>
    );
  }
  if (p.kind === "bars") {
    return (
      <Card className="p-5">
        <PanelHead title={p.title} link={p.link} />
        <div className="space-y-3">
          {p.rows.map((r) => (
            <div key={r.label} className="flex items-center gap-3 text-sm">
              <span className="w-28 shrink-0 truncate text-fg-secondary">{r.label}</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-subtle">
                <div className={`h-full rounded-full ${r.warn ? "bg-warning" : "bg-primary"}`} style={{ width: `${Math.max(2, Math.min(100, r.pct))}%` }} />
              </div>
              <span className="w-11 shrink-0 text-right text-fg">{r.text}</span>
            </div>
          ))}
          {p.rows.length === 0 && <p className="text-sm text-muted">{p.empty}</p>}
        </div>
      </Card>
    );
  }
  if (p.kind === "chart") {
    const max = Math.max(1, ...p.bars.map((b) => b.value));
    return (
      <Card className="p-5">
        <PanelHead title={p.title} />
        <div className="flex h-36 items-end gap-2">
          {p.bars.map((b, i) => (
            <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1 text-xs text-muted">
              <span className="text-fg">{b.value ? `${b.value}${p.unit}` : ""}</span>
              <div className={`w-full rounded-t-md ${b.value ? "bg-primary" : "bg-subtle"}`} style={{ height: `${b.value ? Math.max(6, (b.value / max) * 72) : 4}%` }} />
              {b.label}
            </div>
          ))}
        </div>
      </Card>
    );
  }
  if (p.kind === "week") {
    return (
      <Card className="p-5">
        <PanelHead title={p.title} link={p.link} />
        <div className="grid grid-cols-[repeat(auto-fit,minmax(5.25rem,1fr))] gap-2">
          {p.days.map((d) => (
            <div key={d.label} className={`min-w-0 rounded-lg bg-subtle px-2 py-2 text-center ${d.today ? "ring-1 ring-primary" : ""}`}>
              <p className="text-xs text-muted">{d.label}</p>
              <p className="my-1 text-sm font-semibold text-fg">{d.hours}</p>
              <p className={`flex items-center justify-center gap-1 whitespace-nowrap text-2xs font-medium ${weekTone[d.tone]}`}>
                <span className="size-1.5 shrink-0 rounded-full bg-current" />
                {d.state}
              </p>
            </div>
          ))}
        </div>
      </Card>
    );
  }
  return (
    <Card className="p-5">
      <PanelHead title={p.title} />
      <ul className="divide-y divide-line-subtle">
        {p.rows.map((r, i) => (
          <li key={`${r.when}${i}`} className="flex items-center gap-3 py-2 text-sm">
            <Badge tone={r.tone} className="shrink-0">{r.when}</Badge>
            <span className="min-w-0 flex-1 truncate text-fg">{r.text}</span>
          </li>
        ))}
        {p.rows.length === 0 && <li className="py-2 text-sm text-muted">{p.empty}</li>}
      </ul>
    </Card>
  );
}

function Panels({ list, className = "" }: { list: Panel[]; className?: string }) {
  return (
    <div className={`grid gap-4 ${className}`}>
      {list.map((p, i) => <PanelCard key={i} p={p} />)}
    </div>
  );
}


export function HomeView({ newYear = false, h, offToday, leave = null, dateLabel, hoursText, lateAfter }: { newYear?: boolean; h: HomeData; leave?: "approved" | "pending" | null; offToday: string | null; dateLabel: string; hoursText: string; lateAfter: string | null }) {
  const mine = h.mine;
  const banner = (
    <Card
      className={`relative flex flex-wrap items-center gap-5 overflow-hidden p-5 ${newYear ? "border-[#c8a03c]/45" : "border-primary/30 bg-gradient-to-r from-primary-light to-surface"}`}
      style={newYear ? { background: "linear-gradient(120deg, rgba(232,200,114,0.16), rgba(185,45,99,0.14) 55%, transparent)" } : undefined}
    >
      {newYear && <Confetti />}
      <div className="relative min-w-0 flex-1 basis-72">
        <Eyebrow>Today</Eyebrow>
        <p className="mt-1 text-xl font-semibold text-fg">
          {mine?.check_in_at
            ? mine.check_out_at
              ? `Checked out ${fmtTime(mine.check_out_at)} · ${hm(h.workedToday)} worked`
              : mine.on_break_since
                ? `On a break since ${fmtTime(mine.on_break_since)} · ${hm(h.workedToday)} worked`
                : `Checked in ${fmtTime(mine.check_in_at)} · ${hm(h.workedToday)} of ${WORKDAY_HOURS}h so far`
            : leave ? "You are on leave today" : "You haven't checked in yet"}
        </p>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
          {mine?.check_in_at ? (
            <>
              {h.lateBy ? <Badge tone="warning">Late by {h.lateBy}</Badge> : <Badge tone="success">On time</Badge>}
              {mine.location_status === "ok" ? (
                <Badge tone={mine.work_mode === "office" ? "success" : "secondary"}>{modeLabel[mine.work_mode]}</Badge>
              ) : (
                <MarkLocation />
              )}
              {mine.on_break_since && <Badge tone="warning">{breakLabel[mine.break_kind ?? "short"]}</Badge>}
              <span>{mine.place ?? OFFICE_NAME}</span>
              {mine.check_out_at && mine.out_location_status && (
                <span>· Checked out {mine.out_location_status === "ok" ? `from ${mine.out_place ?? "an unnamed place"}` : "(location not shared)"}</span>
              )}
            </>
          ) : leave ? (
            <Badge tone="secondary">On leave today</Badge>
          ) : offToday ? (
            <Badge tone="secondary">{offToday}</Badge>
          ) : (
            <span>Office hours {hoursText}{lateAfter ? `, late after ${lateAfter}` : ""}.</span>
          )}
        </p>
        {mine?.check_in_at && (
          <p className="mt-2 text-xs text-muted">
            If your check-in details are not accurate, please{" "}
            <Link href="/checkin#regularise" className="font-medium text-brand-fg underline underline-offset-2">raise a regularisation request</Link>.
          </p>
        )}
      </div>
      {newYear && <p className="relative text-xs font-medium tracking-[0.2em]" style={{ color: "var(--ny-gold)" }}>HAPPY 2027</p>}
      <CheckInButton checkedIn={!!mine?.check_in_at} checkedOut={!!mine?.check_out_at} offReason={offToday} leave={leave} dateLabel={dateLabel} punch={mine?.check_in_at ? { checkInAt: mine.check_in_at, breakMinutes: mine.break_minutes ?? 0, onBreakSince: mine.on_break_since ?? null } : undefined} />
    </Card>
  );

  const kpiGrid = (cols: string) => <div className={`grid gap-4 ${cols}`}>{h.kpis.map((k) => <KpiCard key={k.label} k={k} />)}</div>;
  const three = "md:grid-cols-2 xl:grid-cols-3";

  let body: React.ReactNode;
  if (h.level === "admin") {
    // Main column and a KPI rail.
    body = (
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <Panels list={h.panels.slice(0, 3)} className="content-start" />
        <div className="grid content-start gap-4">
          {h.kpis.map((k) => <KpiCard key={k.label} k={k} />)}
          {h.panels.slice(3).map((p, i) => <PanelCard key={i} p={p} />)}
        </div>
      </div>
    );
  } else if (h.level === "hr") {
    // Sections: Today, This week, then the rest.
    body = (
      <div className="space-y-4">
        <p className="text-xs font-medium uppercase tracking-wider text-brand-fg">Today</p>
        <Panels list={h.panels.slice(0, 2)} className="md:grid-cols-2" />
        <p className="pt-2 text-xs font-medium uppercase tracking-wider text-brand-fg">This week</p>
        {kpiGrid("sm:grid-cols-2 xl:grid-cols-4")}
        <Panels list={h.panels.slice(2)} className={three} />
      </div>
    );
  } else {
    // Four KPIs, then the panels in three columns.
    body = (
      <div className="space-y-4">
        {kpiGrid("sm:grid-cols-2 xl:grid-cols-4")}
        <Panels list={h.panels} className={three} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {banner}
      {body}
    </div>
  );
}
