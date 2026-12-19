import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, EmptyState, Eyebrow, Notice } from "@/components/ui";
import { SETUP, canPost, categoryLabel, companyNotReady, initialsOf, upcomingOccasions, type AnnouncementCategory } from "@/lib/company";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/supabase/server";
import { teamToday } from "@/lib/workday";
import { ComposeForm, PostControls, ReadButton, Reactions } from "./forms";

type Row = { id: string; title: string; body: string; category: AnnouncementCategory; pinned: boolean; expires_on: string | null; created_by: string | null; created_at: string };

const when = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

export default async function AnnouncementsPage() {
  const me = await getProfile();
  if (!me) redirect("/");
  const db = createAdminClient();
  const today = teamToday();
  const [{ data, error }, { data: reads }, { data: reacts }, { data: people }, { count: headcount }, { data: off }] = await Promise.all([
    db.from("announcements").select("*").order("pinned", { ascending: false }).order("created_at", { ascending: false }).limit(60),
    db.from("announcement_reads").select("announcement_id, user_id"),
    db.from("announcement_reactions").select("announcement_id, user_id, emoji"),
    db.from("profiles").select("id, full_name, birthday, hide_birthday, joined_on").eq("active", true),
    db.from("profiles").select("id", { count: "exact", head: true }).eq("active", true),
    db.from("days").select("user_id, status").eq("work_date", today).in("status", ["full_day_leave", "wfh"]),
  ]);
  const ready = !companyNotReady(error);
  const posts = ((data ?? []) as Row[]).filter((r) => !r.expires_on || r.expires_on >= today);
  const nameOf = new Map((people ?? []).map((p) => [p.id as string, (p.full_name as string) || "Someone"]));
  const readBy = new Map<string, Set<string>>();
  for (const r of reads ?? []) (readBy.get(r.announcement_id as string) ?? readBy.set(r.announcement_id as string, new Set()).get(r.announcement_id as string)!).add(r.user_id as string);
  const occasions = upcomingOccasions((people ?? []) as never, today);
  const poster = canPost(me);
  const away = (off ?? []).map((o) => ({ name: nameOf.get(o.user_id as string) ?? "", leave: o.status === "full_day_leave" })).filter((o) => o.name);

  return (
    <AppShell profile={me} title="Announcements" description="News and notices from the company." actions={poster ? <ComposeForm /> : undefined}>
      {!ready && <Notice tone="info">{SETUP}</Notice>}
      <div className="mt-2 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-4">
          {ready && posts.length === 0 && <EmptyState title="No announcements yet">When HR or Leadership posts one, it shows up here and in your bell.</EmptyState>}
          {posts.map((a) => {
            const seen = readBy.get(a.id) ?? new Set<string>();
            const counts: Record<string, number> = {};
            const mine: string[] = [];
            for (const r of reacts ?? []) {
              if (r.announcement_id !== a.id) continue;
              counts[r.emoji as string] = (counts[r.emoji as string] ?? 0) + 1;
              if (r.user_id === me.id) mine.push(r.emoji as string);
            }
            return (
              <Card key={a.id} className={a.pinned ? "border-l-4 border-l-primary p-5" : "p-5"}>
                <div className="flex flex-wrap items-center gap-2">
                  {a.pinned && <Badge tone="primary">📌 Pinned</Badge>}
                  <Badge tone={a.category === "policy" ? "warning" : a.category === "event" ? "info" : "neutral"}>{categoryLabel[a.category]}</Badge>
                  <span className="ml-auto" />
                  {poster && <PostControls id={a.id} pinned={a.pinned} />}
                </div>
                <h2 className="mt-3 text-lg font-semibold text-fg">{a.title}</h2>
                {a.body && <p className="mt-1 whitespace-pre-line text-sm text-fg-secondary">{a.body}</p>}
                <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-muted">
                  <span>{nameOf.get(a.created_by ?? "") ?? "Cadence"} · {when(a.created_at)}</span>
                  {poster && <span>{seen.size} of {headcount ?? 0} read</span>}
                  <span className="ml-auto" />
                  {!seen.has(me.id) && <ReadButton id={a.id} />}
                </div>
                <div className="mt-3"><Reactions id={a.id} counts={counts} mine={mine} /></div>
              </Card>
            );
          })}
        </div>
        <div className="grid content-start gap-4">
          <Card className="p-5">
            <Eyebrow>Birthdays and anniversaries</Eyebrow>
            <p className="mt-1 text-xs text-muted">Next 14 days</p>
            {occasions.length === 0 ? (
              <p className="mt-3 text-sm text-fg-secondary">Nothing coming up.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line-subtle">
                {occasions.map((o) => (
                  <li key={o.id + o.kind} className="flex items-center gap-3 py-2.5">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-on-brand">{o.initials || initialsOf(o.name)}</span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-fg">{o.name}</div>
                      <div className="text-xs text-muted">{o.label}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-muted">Add or hide your birthday in Settings.</p>
          </Card>
          {away.length > 0 && (
            <Card className="p-5">
              <Eyebrow>Who&apos;s off today</Eyebrow>
              <p className="mt-2 text-sm text-fg-secondary">{away.map((o) => `${o.name} (${o.leave ? "leave" : "WFH"})`).join(" · ")}</p>
            </Card>
          )}
        </div>
      </div>
    </AppShell>
  );
}
