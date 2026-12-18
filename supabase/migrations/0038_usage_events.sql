-- Usage tracking and heatmaps (IP-95). Needs 0001-0037 first. Safe to run more than once.
-- One row per page view or click. Never stores typed text, names, pay, bank or HR data.
-- Written by the server (service role) after the app checks who is signed in.
-- Only admins, leadership and akshay.p@ideogfx.com can read it. env separates BA ('ba') from GA ('ga').

create table if not exists public.usage_events (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  env        text not null check (env in ('ba','ga','dev')),
  user_id    uuid references public.profiles (id) on delete set null,
  role       text not null default 'employee',
  session_id text not null default '',
  kind       text not null check (kind in ('view','click','rage')),
  path       text not null,
  from_path  text,
  target     text,
  x_pm       integer,   -- click position across the page, 0-1000
  y_px       integer,   -- click position down the page, in pixels
  desktop    boolean not null default true
);
create index if not exists usage_events_idx on public.usage_events (env, created_at desc);
create index if not exists usage_events_path_idx on public.usage_events (env, path, kind, created_at desc);

alter table public.usage_events enable row level security;

drop policy if exists "admins and leadership read usage" on public.usage_events;
create policy "admins and leadership read usage" on public.usage_events for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.role = 'executive' or lower(p.email) = 'akshay.p@ideogfx.com')));

grant select on public.usage_events to authenticated;
grant all on public.usage_events to service_role;
grant usage, select on all sequences in schema public to service_role;
