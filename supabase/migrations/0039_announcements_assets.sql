-- Announcements, birthdays and the asset register (IP-20). Needs 0001-0038 first. Safe to run more than once.
--  * profiles.birthday / hide_birthday: day and month are shown to colleagues, never the year.
--  * announcements, announcement_reads, announcement_reactions: company notices with read and emoji counts.
--  * assets, asset_history: the register of laptops, monitors, phones and so on, and who held each one.
-- Writes go through the server (service role); people can read what they are allowed to see.

alter table public.profiles add column if not exists birthday date;
alter table public.profiles add column if not exists hide_birthday boolean not null default false;

create table if not exists public.announcements (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  body       text not null default '',
  category   text not null default 'company' check (category in ('company','policy','event')),
  pinned     boolean not null default false,
  expires_on date,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists announcements_created_idx on public.announcements (created_at desc);

create table if not exists public.announcement_reads (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  read_at         timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

create table if not exists public.announcement_reactions (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  emoji           text not null check (emoji in ('👍','👏','😀','🎉')),
  created_at      timestamptz not null default now(),
  primary key (announcement_id, user_id, emoji)
);

create table if not exists public.assets (
  id              uuid primary key default gen_random_uuid(),
  tag             text not null unique,
  name            text not null,
  kind            text not null default 'laptop' check (kind in ('laptop','monitor','phone','id_card','access','other')),
  serial          text not null default '',
  purchased_on    date,
  status          text not null default 'in_stock' check (status in ('in_stock','assigned','in_repair','retired')),
  assignee_id     uuid references public.profiles (id) on delete set null,
  assigned_on     date,
  acknowledged_at timestamptz,
  notes           text not null default '',
  created_at      timestamptz not null default now()
);
create index if not exists assets_assignee_idx on public.assets (assignee_id);

create table if not exists public.asset_history (
  id          uuid primary key default gen_random_uuid(),
  asset_id    uuid not null references public.assets (id) on delete cascade,
  user_id     uuid references public.profiles (id) on delete set null,
  assigned_on date not null,
  returned_on date
);
create index if not exists asset_history_idx on public.asset_history (asset_id, assigned_on desc);

alter table public.announcements enable row level security;
alter table public.announcement_reads enable row level security;
alter table public.announcement_reactions enable row level security;
alter table public.assets enable row level security;
alter table public.asset_history enable row level security;

drop policy if exists "read announcements" on public.announcements;
create policy "read announcements" on public.announcements for select to authenticated using (true);
drop policy if exists "read own announcement reads" on public.announcement_reads;
create policy "read own announcement reads" on public.announcement_reads for select to authenticated using (user_id = auth.uid());
drop policy if exists "read announcement reactions" on public.announcement_reactions;
create policy "read announcement reactions" on public.announcement_reactions for select to authenticated using (true);
drop policy if exists "read own assets" on public.assets;
create policy "read own assets" on public.assets for select to authenticated using (assignee_id = auth.uid() or public.current_is_admin());
drop policy if exists "read asset history" on public.asset_history;
create policy "read asset history" on public.asset_history for select to authenticated using (public.current_is_admin());

grant select on public.announcements, public.announcement_reads, public.announcement_reactions, public.assets, public.asset_history to authenticated;
grant all on public.announcements, public.announcement_reads, public.announcement_reactions, public.assets, public.asset_history to service_role;
