# Cadence

Employees log daily tasks, hours and leave. Reporting managers approve their team's day, and an approved summary is emailed to leadership.

Stack: Next.js (App Router) · Supabase (Postgres + email sign-in) · Vercel · Resend.

## Status

- [x] Phase 1: Foundation and sign-in (roles: employee, manager, leadership; reporting lines)
- [x] Phase 2: Go live (People screen for admins, deploy setup below)
- [x] Phase 3: Daily entry (run `supabase/migrations/0003_daily_entry.sql` in the Supabase SQL Editor)
- [x] Phase 4: Manager approval (run `supabase/migrations/0004_approvals.sql`)
- [x] Phase 5: Daily report email and reminders (run `supabase/migrations/0005_daily_report.sql`; see "Daily report" below)
- [x] Phase 4b: Manager permissions, backup approvers, project leads and task review (run `supabase/migrations/0007_manager_permissions.sql`)
- [ ] Phase 6: Pilot with the IDEO Graphics team
- [ ] Phase 7: Leave tracking and insights
- [x] First sign-in: temporary passwords must be changed (run `supabase/migrations/0009_first_sign_in.sql`)
- [x] HR access: HR flag, everyone's leave, leave setup for HR (run `supabase/migrations/0010_hr_access.sql`)
- [x] HR: attendance register + CSV, April–March leave year, carry-forward, pro-rata, adjustments, onboarding/offboarding, HR summary (run `supabase/migrations/0011_hr_lifecycle.sql`)

## Design

Brand: the Cadence branding kit lives in `brand/` (logos, app icons, colours, guidelines). Tagline: *The rhythm of work.* In the app, use `<Logo />` or `<RhythmMark />` from `src/components/ui` rather than the image files; the favicon and home-screen icon are `src/app/favicon.ico` and `apple-icon.png`, both from `brand/App-Icons`.

The UI follows the [Meld design system](https://meld-design-system.vercel.app) with the Geist typeface (chosen over Meld's Space Grotesk for a more neutral, enterprise feel), Meld's colours, type scale and light/dark themes.

- Tokens live in `src/app/globals.css` and are exposed as Tailwind names (`bg-surface`, `text-muted`, `border-line-subtle`, `bg-primary`…).
- Shared components live in `src/components/ui` (`Button`, `Input`, `Select`, `Checkbox`, `Field`, `Card`, `Badge`, `Notice`, `Eyebrow`, `EmptyState`, `Logo`). Build new screens from these instead of styling raw elements.

## Go live, step by step

You need free accounts on Supabase, Vercel and Resend, and access to add DNS records to the email domain.

### 1. Supabase (database and sign-in)

1. Create a project at supabase.com. Pick the region closest to the team.
2. SQL Editor: run each file in `supabase/migrations/` in order (`0001_…`, `0002_…`, and so on; `0006_grants.sql` is safe to re-run any time). When a new file appears, run just that one.
3. Project Settings > API: copy the **Project URL**, the **anon** key and the **service_role** key. Keep the service_role key secret.

### 2. Resend (email)

1. At resend.com, add the domain you'll send from (for example `yourcompany.com`) and add the DNS records it shows. Wait until it says **Verified**.
2. Create an API key.
3. Supabase > Authentication > Emails > SMTP Settings: turn on custom SMTP with
   host `smtp.resend.com`, port `465`, username `resend`, password = the Resend API key,
   sender `cadence@yourcompany.com`, sender name `Cadence`.
   For ideogfx.com the sender is `cadence@ideogfx.com`. Add the records Resend shows (SPF, DKIM and, if offered, a DMARC TXT) in Squarespace > Domains > ideogfx.com > DNS > Custom records, keeping any existing Google/Workspace MX records.
   Supabase's built-in sender only allows a few emails an hour, so sign-in links need this.

### 3. Vercel (hosting)

1. At vercel.com, **Add New > Project** and import the `cadence` GitHub repo.
2. Add these environment variables (values from step 1), then **Deploy**:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `NEXT_PUBLIC_SITE_URL` = the address Vercel gives you, such as `https://cadence-xyz.vercel.app`
3. Back in Supabase > Authentication > URL Configuration: set **Site URL** to that address and add `<address>/auth/callback` to **Redirect URLs**.

### 4. First admin

1. Supabase > Authentication > Users > **Add user > Create new user**, with your email and **Auto Confirm User** ticked.
2. Table Editor > `profiles`: fill in your `full_name`, set `role`, and tick `is_admin`.
3. Open the live site and sign in with your email. You'll see **People** in the header.

**Sign-in for now (testing):** email and password. Set your own password with the SQL snippet below, then add everyone else from the **People** screen with a starting password you share with them. Email-link sign-in comes back once Resend is set up on our domain.

```sql
-- Supabase > SQL Editor: set a password for an existing user
update auth.users
set encrypted_password = extensions.crypt('CHOOSE-A-PASSWORD', extensions.gen_salt('bf'))
where email = 'you@yourcompany.com';
```

From then on, add everyone from the **People** screen: name, email, starting password, role and who they report to. Unticking **Active** blocks someone's sign-in but keeps their history.

## Run locally

Copy `.env.example` to `.env.local`, fill in the values, then `npm install && npm run dev` and open http://localhost:3000.

## Daily report and reminders

Three Vercel Cron jobs (in `vercel.json`, times in India time) run on working days (Monday to Friday unless `NEXT_PUBLIC_WORK_DAYS` says otherwise):

- **9:45 AM** `/api/cron/digest-people`: one email per person with alerts they haven't opened (never payroll; opt out in Settings).
- **7 PM** `/api/cron/remind-people`: emails anyone who hasn't submitted today (skips holidays and approved leave).
- **9:00 PM** `/api/cron/remind-managers`: one email to each approver with timesheets, leave and regularisations waiting.
- **10:00 PM** `/api/cron/report`: closes today's report (every approved day not yet reported, including late approvals from earlier days) and emails it to everyone with the Leadership role.

Leadership and admins can read the report any time on the **Reports** screen, so it works before email is set up.

To turn email on:
1. Set up Resend on the sending domain (step 2 above).
2. In Vercel > Settings > Environment Variables, add `RESEND_API_KEY`, `EMAIL_FROM` (for example `Cadence <cadence@ideogfx.com>`), `CRON_SECRET` (any long random string) and `EMAIL_ENABLED=true`, then redeploy.

Without `EMAIL_ENABLED=true` the jobs still run and close each report, but skip sending.

## Custom domain (cadence.ideogfx.com)

1. Vercel > Cadence project > Settings > Domains: add `cadence.ideogfx.com` to Production (`main`). Add `beta.cadence.ideogfx.com` and assign it to the `preview` branch for BA.
2. Squarespace > Domains > ideogfx.com > DNS > Custom records: add a CNAME for host `cadence` (and `beta.cadence`) with the target Vercel shows. Vercel issues SSL automatically.
3. Vercel env vars: set `NEXT_PUBLIC_SITE_URL=https://cadence.ideogfx.com` for Production (and the beta address for Preview), then redeploy.
4. Supabase > Authentication > URL Configuration: Site URL `https://cadence.ideogfx.com`; Redirect URLs keep the vercel.app ones and add `https://cadence.ideogfx.com/**` and `https://beta.cadence.ideogfx.com/**`.

Email sends only on GA (Vercel Production). BA and local runs never send, whatever the env vars say. Test accounts whose username starts with "qa" never receive email.
