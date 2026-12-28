import { Forward } from "@/components/Forward";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { UsageHeatmap } from "@/components/UsageHeatmap";
import { Card, EmptyState, Eyebrow, cx } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile, homeFor } from "@/lib/supabase/server";
import { SCREEN_NAMES, canSeeUsage, usageEnv } from "@/lib/usage";

type Ev = { user_id: string | null; session_id: string; kind: string; path: string; from_path: string | null; target: string | null; x_pm: number | null; y_px: number | null; desktop: boolean };

const screen = (p: string) => SCREEN_NAMES[p] ?? p;
const tally = (items: string[]) => {
  const m = new Map<string, number>();
  for (const i of items) m.set(i, (m.get(i) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};

export default async function UsagePage({ searchParams }: { searchParams: Promise<{ days?: string; env?: string; page?: string }> }) {
  const profile = await getProfile();
  if (!profile) redirect("/");
  if (!canSeeUsage(profile)) return <Forward to={homeFor[profile.role]} />;

  const q = await searchParams;
  const days = q.days === "30" ? 30 : q.days === "1" ? 1 : 7;
  const env = q.env === "ba" || q.env === "ga" ? q.env : usageEnv() === "dev" ? "ba" : usageEnv();
  const since = new Date(Date.now() - days * 86400000).toISOString();

  // The service role is used only after the check above. Read in pages of 1000.
  const db = createAdminClient();
  const events: Ev[] = [];
  let tableMissing = false;
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await db
      .from("usage_events")
      .select("user_id, session_id, kind, path, from_path, target, x_pm, y_px, desktop")
      .eq("env", env)
      .gte("created_at", since)
      .order("id", { ascending: false })
      .range(from, from + 999);
    if (error) {
      tableMissing = true;
      break;
    }
    events.push(...(data as Ev[]));
    if (!data || data.length < 1000) break;
  }
  const { count: everyone } = await db.from("profiles").select("id", { count: "exact", head: true }).eq("active", true);

  const views = events.filter((e) => e.kind === "view");
  const clicks = events.filter((e) => e.kind !== "view");
  const rage = events.filter((e) => e.kind === "rage");
  const activePeople = new Set(events.map((e) => e.user_id).filter(Boolean)).size;
  const screens = tally(views.map((v) => v.path)).slice(0, 8);
  const targets = tally(clicks.filter((c) => c.target && c.target !== "page").map((c) => `${screen(c.path)} · ${c.target}`)).slice(0, 8);
  const flows = tally(views.filter((v) => v.from_path && v.from_path !== v.path).map((v) => `${screen(v.from_path!)} → ${screen(v.path)}`)).slice(0, 8);
  const rageSpots = tally(rage.map((r) => `${screen(r.path)} · ${r.target ?? "page"}`)).slice(0, 5);

  const heatPath = q.page && screens.some(([p]) => p === q.page) ? q.page : (screens[0]?.[0] ?? "/home");
  const points = clicks.filter((c) => c.path === heatPath && c.desktop && c.x_pm !== null && c.y_px !== null).map((c) => ({ x: c.x_pm!, y: c.y_px! }));
  const hrefFor = (o: Record<string, string>) => `/usage?${new URLSearchParams({ days: String(days), env, page: heatPath, ...o }).toString()}`;
  const maxScreen = screens[0]?.[1] ?? 1;

  return (
    <AppShell title="Usage" description="Which screens and buttons are used, and what leads to them. Visible to admins and leadership only. Pay, HR, review and sign-in screens are never tracked.">
      <div className="mb-6 flex flex-wrap items-center gap-2">
        {[["1", "Today"], ["7", "7 days"], ["30", "30 days"]].map(([d, l]) => (
          <Link key={d} href={hrefFor({ days: d })} className={cx("rounded-full border px-3 py-1 text-sm", String(days) === d ? "border-primary bg-subtle text-fg" : "border-line-subtle text-muted")}>{l}</Link>
        ))}
        <span className="mx-2 h-4 w-px bg-line-subtle" />
        {[["ba", "BA"], ["ga", "GA"]].map(([e, l]) => (
          <Link key={e} href={hrefFor({ env: e })} className={cx("rounded-full border px-3 py-1 text-sm", env === e ? "border-primary bg-subtle text-fg" : "border-line-subtle text-muted")}>{l} data</Link>
        ))}
      </div>

      {tableMissing ? (
        <EmptyState title="Usage tracking is not set up yet">Run migration 0038_usage_events.sql in Supabase, then come back.</EmptyState>
      ) : events.length === 0 ? (
        <EmptyState title="No usage recorded yet">As people use {env.toUpperCase()}, screens, clicks and heatmaps appear here.</EmptyState>
      ) : (
        <>
          <Card className="p-5">
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="People active" value={`${activePeople} / ${everyone ?? "?"}`} />
              <Stat label="Screen views" value={String(views.length)} />
              <Stat label="Clicks" value={String(clicks.length)} />
              <Stat label="Rage clicks" value={String(rage.length)} hint="3 fast clicks in one spot" />
            </dl>
          </Card>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <section>
              <Eyebrow>Most used screens</Eyebrow>
              <Card className="mt-3 p-5">
                <ul className="space-y-3">
                  {screens.map(([p, n]) => (
                    <li key={p} className="grid grid-cols-[minmax(0,9rem)_1fr_3rem] items-center gap-3">
                      <span className="truncate text-sm text-fg">{screen(p)}</span>
                      <span className="h-2 rounded-full bg-subtle"><span className="block h-2 rounded-full bg-primary" style={{ width: `${Math.max(3, (n / maxScreen) * 100)}%` }} /></span>
                      <span className="text-right text-sm tabular-nums text-muted">{n}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
            <section>
              <Eyebrow>What leads where</Eyebrow>
              <Card className="mt-3 p-5">
                <List rows={flows} empty="Not enough movement between screens yet." />
              </Card>
            </section>
            <section>
              <Eyebrow>Most clicked buttons</Eyebrow>
              <Card className="mt-3 p-5"><List rows={targets} empty="No clicks yet." /></Card>
            </section>
            <section>
              <Eyebrow>Where people get stuck</Eyebrow>
              <Card className="mt-3 p-5"><List rows={rageSpots} empty="No rage clicks. Nothing looks stuck." /></Card>
            </section>
          </div>

          <section className="mt-10">
            <Eyebrow>Click heatmap</Eyebrow>
            <div className="mt-3 flex flex-wrap gap-2">
              {screens.map(([p]) => (
                <Link key={p} href={hrefFor({ page: p })} className={cx("rounded-full border px-3 py-1 text-sm", heatPath === p ? "border-primary bg-subtle text-fg" : "border-line-subtle text-muted")}>{screen(p)}</Link>
              ))}
            </div>
            <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
              {points.length} desktop clicks on {screen(heatPath)}.
              <span className="inline-block h-2 w-28 rounded-full" style={{ background: "linear-gradient(90deg,#2563eb,#22c55e,#facc15,#f97316,#dc2626)" }} />
              <span>few → many</span>
            </p>
            <div className="mt-3"><UsageHeatmap path={heatPath} points={points} /></div>
          </section>
        </>
      )}
    </AppShell>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums text-fg">{value}</dd>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

function List({ rows, empty }: { rows: [string, number][]; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="space-y-2">
      {rows.map(([l, n]) => (
        <li key={l} className="flex items-center justify-between gap-3 text-sm">
          <span className="truncate text-fg">{l}</span>
          <span className="tabular-nums text-muted">{n}</span>
        </li>
      ))}
    </ul>
  );
}
