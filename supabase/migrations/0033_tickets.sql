-- Raise an Issue (tickets). Needs 0001-0032 first. Safe to run more than once.
--  * tickets: one row per issue a person raises. Written by the server (service role);
--    the person who raised it can read their own.
--  * ticket_messages: the reply thread. internal = true is an admin-only note.
--  * ticket_files: screenshots, images and short videos (up to 30 s) kept in a private bucket.
-- Alerts use the existing notifications table (category 'system'), so no change there.

create table if not exists public.tickets (
  id          uuid primary key default gen_random_uuid(),
  number      bigint generated always as identity,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  category    text not null check (category in ('bug','attendance','leave','payroll','access','suggestion','other')),
  title       text not null,
  description text not null default '',
  status      text not null default 'open' check (status in ('open','in_progress','resolved')),
  assignee_id uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists tickets_user_idx on public.tickets (user_id, created_at desc);
create index if not exists tickets_status_idx on public.tickets (status, created_at desc);

create table if not exists public.ticket_messages (
  id         uuid primary key default gen_random_uuid(),
  ticket_id  uuid not null references public.tickets (id) on delete cascade,
  author_id  uuid references public.profiles (id) on delete set null,
  body       text not null,
  internal   boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists ticket_messages_idx on public.ticket_messages (ticket_id, created_at);

create table if not exists public.ticket_files (
  id            uuid primary key default gen_random_uuid(),
  ticket_id     uuid not null references public.tickets (id) on delete cascade,
  storage_path  text not null,
  file_name     text not null,
  mime_type     text not null,
  size_bytes    bigint not null default 0,
  duration_s    numeric,
  created_at    timestamptz not null default now()
);
create index if not exists ticket_files_idx on public.ticket_files (ticket_id);

alter table public.tickets enable row level security;
alter table public.ticket_messages enable row level security;
alter table public.ticket_files enable row level security;

drop policy if exists "read own tickets" on public.tickets;
create policy "read own tickets" on public.tickets for select using (user_id = auth.uid());
drop policy if exists "read own ticket messages" on public.ticket_messages;
create policy "read own ticket messages" on public.ticket_messages for select
  using (internal = false and exists (select 1 from public.tickets t where t.id = ticket_id and t.user_id = auth.uid()));
drop policy if exists "read own ticket files" on public.ticket_files;
create policy "read own ticket files" on public.ticket_files for select
  using (exists (select 1 from public.tickets t where t.id = ticket_id and t.user_id = auth.uid()));

-- Private bucket: images up to 5 MB are checked in the app; the bucket cap is the video limit.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tickets', 'tickets', false, 26214400,
  array['image/png','image/jpeg','image/webp','video/mp4','video/webm','video/quicktime'])
on conflict (id) do update set public = false, file_size_limit = 26214400,
  allowed_mime_types = array['image/png','image/jpeg','image/webp','video/mp4','video/webm','video/quicktime'];

-- People upload into their own folder (<their id>/...). Reading goes through signed links from the server.
drop policy if exists "tickets upload own folder" on storage.objects;
create policy "tickets upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'tickets' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "tickets read own folder" on storage.objects;
create policy "tickets read own folder" on storage.objects for select to authenticated
  using (bucket_id = 'tickets' and (storage.foldername(name))[1] = auth.uid()::text);

grant select on public.tickets, public.ticket_messages, public.ticket_files to authenticated;
grant all on public.tickets, public.ticket_messages, public.ticket_files to service_role;
