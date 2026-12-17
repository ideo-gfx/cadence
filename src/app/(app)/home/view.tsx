import Link from "next/link";
import { Badge, Card, Eyebrow, Icon } from "@/components/ui";
import { OFFICE_NAME, breakLabel, fmtTime, hm, modeLabel } from "@/lib/punches";
import type { HomeData, Kpi, Panel } from "@/lib/home";
import { WORKDAY_HOURS } from "@/lib/workday";
import { CheckInButton } from "../checkin/forms";

function KpiCard({ k }: { k: Kpi }) {
  return (
    <Link href={k.href} className="block">
      <Card className="h-full p-4 transition-colors hover:border-line-interactive">
        <Eyebrow>{k.label}</Eyebrow>
        <p className="mt-2 text-2xl font-semibold tracking-tight text-fg">{k.value}</p>
        {k.progress != null && (
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-subtle">
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, k.progress)}%` }} />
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

function PanelCard({ p }: { p: Panel }) {
  if (p.kind === "list") {
    return (
      <Card className="p-5">
        <PanelHead title={p.title} link={p.link} />
        <ul className="divide-y divide-line-subtle">
          {p.rows.map((a) => (
            <li key={a.text}>
              <Link href={a.href} className="flex items-center justify-between gap-3 py-2.5 text-sm text-fg hover:text-brand-fg">
                <span className="flex items-center gap-2"><span className="size-2 shrink-0 rounded-full bg-primary" />{a.text}</span>
                <Icon name="arrow-right" size={16} className="text-muted" />
              </Link>
            </li>
          ))}
          {p.rows.length === 0 && <li className="py-2 text-sm text-muted">{p.empty}</li>}
        </ul>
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


export function HomeView({ h, offToday, onLeave = false, dateLabel, hoursText, lateAfter }: { h: HomeData; onLeave?: boolean; offToday: string | null; dateLabel: string; hoursText: string; lateAfter: string | null }) {
  const mine = h.mine;
  const banner = (
    <Card className="flex flex-wrap items-center gap-5 border-primary/30 bg-gradient-to-r from-primary-light to-surface p-5">
      <div className="min-w-0 flex-1 basis-72">
        <Eyebrow>Today</Eyebrow>
        <p className="mt-1 text-xl font-semibold text-fg">
          {mine?.check_in_at
            ? mine.check_out_at
              ? `Checked out ${fmtTime(mine.check_out_at)} · ${hm(h.workedToday)} worked`
              : mine.on_break_since
                ? `On a break since ${fmtTime(mine.on_break_since)} · ${hm(h.workedToday)} worked`
                : `Checked in ${fmtTime(mine.check_in_at)} · ${hm(h.workedToday)} of ${WORKDAY_HOURS}h so far`
            : "You haven't checked in yet"}
        </p>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
          {mine?.check_in_at ? (
            <>
              {h.lateBy ? <Badge tone="warning">Late by {h.lateBy}</Badge> : <Badge tone="success">On time</Badge>}
              <Badge tone={mine.work_mode === "office" ? "success" : "secondary"}>
                {mine.location_status === "ok" ? modeLabel[mine.work_mode] : "Location not shared"}
              </Badge>
              {mine.on_break_since && <Badge tone="warning">{breakLabel[mine.break_kind ?? "short"]}</Badge>}
              <span>{mine.place ?? OFFICE_NAME}</span>
            </>
          ) : onLeave ? (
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
      <CheckInButton checkedIn={!!mine?.check_in_at} checkedOut={!!mine?.check_out_at} offReason={offToday} onLeave={onLeave} dateLabel={dateLabel} punch={mine?.check_in_at ? { checkInAt: mine.check_in_at, breakMinutes: mine.break_minutes ?? 0, onBreakSince: mine.on_break_since ?? null } : undefined} />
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
