-- Notifications (in-app bell). Needs 0001-0021 first. Safe to run more than once.
--  * notifications: one row per alert for one person. Rows are written by the server
--    (service role); a person can read, mark read and clear only their own.
--  * notification_prefs: a person's opt-out per category. No row = on.
--    Login, logout and the 7 PM timesheet reminder are fixed defaults and are not stored here.

create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  category   text not null check (category in ('timesheet','leave','profile','payroll','attendance','documents','reminder','system')),
  title      text not null,
  body       text not null default '',
  href       text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
drop policy if exists "read own notifications" on public.notifications;
create policy "read own notifications" on public.notifications for select using (user_id = auth.uid());
drop policy if exists "update own notifications" on public.notifications;
create policy "update own notifications" on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "delete own notifications" on public.notifications;
create policy "delete own notifications" on public.notifications for delete using (user_id = auth.uid());

create table if not exists public.notification_prefs (
  user_id  uuid not null references public.profiles (id) on delete cascade,
  category text not null check (category in ('timesheet','leave','profile','payroll','attendance','documents')),
  enabled  boolean not null default true,
  primary key (user_id, category)
);
alter table public.notification_prefs enable row level security;
drop policy if exists "manage own prefs" on public.notification_prefs;
create policy "manage own prefs" on public.notification_prefs for all using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, update, delete on public.notifications to authenticated;
grant select, insert, update, delete on public.notification_prefs to authenticated;
grant all on public.notifications, public.notification_prefs to service_role;
