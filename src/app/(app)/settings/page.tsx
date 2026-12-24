import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Badge, Card } from "@/components/ui";
import { accessLabel, accessOf } from "@/lib/people";
import { createClient, getProfile } from "@/lib/supabase/server";
import { EMAIL_DIGEST, LOCKED_ALERTS, OPTIONAL_CATEGORIES } from "@/lib/notify";
import { THEME_COOKIE, parseTheme } from "@/lib/theme";
import { InstallApp } from "./InstallApp";
import { BirthdayForm } from "../announcements/forms";
import { CancelRequest, DesktopAlerts, NotificationToggle, PasswordForm, ProfileForm, ThemeChoice } from "./forms";

export type ChangeRequest = {
  id: string;
  full_name: string | null;
  employee_code: string | null;
  designation: string | null;
  state: "pending" | "approved" | "declined" | "cancelled";
  code_counts: boolean;
  review_note: string;
  created_at: string;
};

const tone = { pending: "secondary", approved: "success", declined: "neutral", cancelled: "neutral" } as const;
const label = { pending: "Waiting for an admin", approved: "Approved", declined: "Declined", cancelled: "Cancelled" } as const;

function summary(r: ChangeRequest) {
  return [
    r.full_name != null && `Name → ${r.full_name}`,
    r.employee_code != null && `Employee ID → ${r.employee_code || "(blank)"}`,
    r.designation != null && `Designation → ${r.designation || "(blank)"}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export default async function SettingsPage() {
  const me = await getProfile();
  if (!me) redirect("/");
  const supabase = await createClient();
  // Before migration 0018 runs this returns an error; the profile section then explains.
  const { data, error } = await supabase
    .from("profile_change_requests")
    .select("id, full_name, employee_code, designation, state, code_counts, review_note, created_at")
    .eq("user_id", me.id)
    .order("created_at", { ascending: false })
    .limit(10);
  // Before migration 0022 runs this returns an error and every alert shows as on.
  const { data: prefRows, error: prefError } = await supabase.from("notification_prefs").select("category, enabled").eq("user_id", me.id);
  const { data: chatLink } = await supabase.from("chat_links").select("enabled").eq("user_id", me.id).maybeSingle();
  const off = new Set((prefRows ?? []).filter((r) => !r.enabled).map((r) => r.category as string));
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  const ready = !error;
  const requests = (data ?? []) as ChangeRequest[];
  const pending = requests.find((r) => r.state === "pending");
  const used = requests.filter((r) => r.state === "approved" && r.code_counts).length;
  const idChangesLeft = Math.max(0, 3 - used);

  return (
    <AppShell profile={me} title="Settings" description="Your account, password and profile details.">
      <div className="max-w-2xl space-y-6">
        <Card className="p-5">
          <h2 className="text-md font-semibold text-fg">Account</h2>
          <dl className="mt-3 grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
            <dt className="text-muted">Email</dt>
            <dd className="text-fg">{me.email}</dd>
            <dt className="text-muted">Role</dt>
            <dd>
              <Badge tone="primary">{accessLabel[accessOf(me)]}</Badge>
            </dd>
          </dl>
          <p className="mt-3 text-xs text-muted">Your email and role are set by an admin.</p>
        </Card>

        <Card className="p-5">
          <h2 className="text-md font-semibold text-fg">Birthday</h2>
          <p className="mb-4 mt-1 text-sm text-fg-secondary">Colleagues get a nudge on your day. Only the day and month are shown.</p>
          <BirthdayForm birthday={me.birthday ?? ""} hide={!!me.hide_birthday} />
        </Card>

        <Card className="p-5">
          <h2 className="text-md font-semibold text-fg">Appearance</h2>
          <p className="mt-1 text-sm text-fg-secondary">Choose how Cadence looks on this browser.</p>
          <ThemeChoice initial={theme} />
        </Card>

        <Card id="install-app" className="scroll-mt-20 p-5">
          <h2 className="text-md font-semibold text-fg">Install App</h2>
          <p className="mb-3 mt-1 text-sm text-fg-secondary">Use Cadence like a phone app, on Android or iPhone.</p>
          <InstallApp />
        </Card>

        <Card className="p-5">
          <h2 className="text-md font-semibold text-fg">Profile</h2>
          <p className="mb-4 mt-1 text-sm text-fg-secondary">
            {me.is_admin
              ? "Changes apply straight away."
              : "Changes to your name, employee ID or designation are applied once an admin approves them."}
          </p>
          {!ready ? (
            <p className="text-sm text-fg-secondary">Profile changes will be available shortly.</p>
          ) : (
            <>
              {pending && (
                <div className="mb-4 rounded-lg border border-line-subtle bg-subtle p-3 text-sm">
                  <p className="font-medium text-fg">Waiting for an admin</p>
                  <p className="mt-1 text-fg-secondary">{summary(pending)}</p>
                  <div className="mt-2">
                    <CancelRequest id={pending.id} />
                  </div>
                </div>
              )}
              <ProfileForm
                key={pending?.id ?? "none"}
                name={me.full_name}
                code={me.employee_code ?? ""}
                designation={me.designation ?? ""}
                isAdmin={me.is_admin}
                idChangesLeft={idChangesLeft}
                blocked={!!pending}
              />
              {requests.filter((r) => r.state !== "pending").length > 0 && (
                <div className="mt-6">
                  <h3 className="text-sm font-medium text-fg">Recent requests</h3>
                  <ul className="mt-2 space-y-2">
                    {requests
                      .filter((r) => r.state !== "pending")
                      .map((r) => (
                        <li key={r.id} className="flex flex-wrap items-center gap-2 text-sm text-fg-secondary">
                          <Badge tone={tone[r.state]}>{label[r.state]}</Badge>
                          <span>{summary(r)}</span>
                          {r.review_note && <span className="text-muted">“{r.review_note}”</span>}
                        </li>
                      ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="text-md font-semibold text-fg">Notifications</h2>
          <p className="mt-1 text-sm text-fg-secondary">Choose which alerts appear in your bell, and whether you get the morning email digest.</p>
          {prefError ? (
            <p className="mt-3 text-sm text-fg-secondary">Notification settings will be available shortly.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line-subtle">
              {OPTIONAL_CATEGORIES.map((c) => (
                <NotificationToggle key={c.key} category={c.key} label={c.label} hint={c.hint} enabled={!off.has(c.key)} />
              ))}
              <NotificationToggle category={EMAIL_DIGEST.key} label={EMAIL_DIGEST.label} hint={EMAIL_DIGEST.hint} enabled={!off.has(EMAIL_DIGEST.key)} />
            </ul>
          )}
          <h3 className="mt-5 text-sm font-medium text-fg">Google Chat</h3>
          {chatLink ? (
            <ul className="mt-1 divide-y divide-line-subtle">
              <NotificationToggle category="chat" label="Send alerts to Google Chat" hint="Optional alerts above also arrive as a Chat message. Reminders always do." enabled={chatLink.enabled} />
            </ul>
          ) : (
            <p className="mt-1 text-xs text-muted">To get reminders in Google Chat, open Chat, start a direct message with the Cadence app and say hi.</p>
          )}
          <DesktopAlerts />
          <h3 className="mt-5 text-sm font-medium text-fg">Always on</h3>
          <ul className="mt-1 divide-y divide-line-subtle">
            {LOCKED_ALERTS.map((a) => (
              <li key={a.label} className="flex items-center justify-between gap-4 py-3 opacity-80">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-fg">{a.label}</p>
                  <p className="text-xs text-muted">{a.hint}</p>
                </div>
                <Badge tone="neutral">On</Badge>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">Mention your manager to configure those options.</p>
        </Card>

        <Card className="p-5">
          <h2 className="text-md font-semibold text-fg">Change password</h2>
          <div className="mt-4">
            <PasswordForm />
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
