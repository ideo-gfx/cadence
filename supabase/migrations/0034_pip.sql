-- PIP & Review (Performance Improvement Plans). Needs 0001-0033 first. Safe to run more than once.
--  * pips: one plan per employee, created by their manager. Status moves like a ticket.
--  * pip_goals / pip_deliverables: what the plan asks for, each with its own status.
--  * pip_notes: check-in notes and the activity log.
--  * pip_concerns: a person on a PIP raises a medical/personal concern. Manager decides first;
--    if approved it goes to leadership, if rejected leadership is only informed.
-- Everything is written by the server (service role). People can read their own rows.

create table if not exists public.pips (
  id           uuid primary key default gen_random_uuid(),
  number       bigint generated always as identity,
  employee_id  uuid not null references public.profiles (id) on delete cascade,
  manager_id   uuid references public.profiles (id) on delete set null,
  start_date   date not null,
  end_date     date not null,
  check_in     text not null default 'weekly' check (check_in in ('weekly','fortnightly','monthly')),
  reason       text not null default '',
  status       text not null default 'draft' check (status in ('draft','awaiting_acceptance','accepted','on_track','at_risk','completed')),
  accepted_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists pips_employee_idx on public.pips (employee_id, created_at desc);
create index if not exists pips_manager_idx on public.pips (manager_id, created_at desc);

create table if not exists public.pip_goals (
  id        uuid primary key default gen_random_uuid(),
  pip_id    uuid not null references public.pips (id) on delete cascade,
  position  int not null default 0,
  text      text not null,
  status    text not null default 'not_started' check (status in ('not_started','in_progress','blocked','done'))
);
create index if not exists pip_goals_idx on public.pip_goals (pip_id, position);

create table if not exists public.pip_deliverables (
  id           uuid primary key default gen_random_uuid(),
  pip_id       uuid not null references public.pips (id) on delete cascade,
  position     int not null default 0,
  name         text not null,
  description  text not null default '',
  due_date     date,
  status       text not null default 'not_started' check (status in ('not_started','in_progress','blocked','done'))
);
create index if not exists pip_deliverables_idx on public.pip_deliverables (pip_id, position);

create table if not exists public.pip_notes (
  id          uuid primary key default gen_random_uuid(),
  pip_id      uuid not null references public.pips (id) on delete cascade,
  author_id   uuid references public.profiles (id) on delete set null,
  kind        text not null default 'note' check (kind in ('note','activity')),
  body        text not null,
  created_at  timestamptz not null default now()
);
create index if not exists pip_notes_idx on public.pip_notes (pip_id, created_at);

create table if not exists public.pip_concerns (
  id                    uuid primary key default gen_random_uuid(),
  employee_id           uuid not null references public.profiles (id) on delete cascade,
  pip_id                uuid references public.pips (id) on delete set null,
  kind                  text not null check (kind in ('medical','personal','other')),
  body                  text not null,
  need                  text not null default '',
  status                text not null default 'pending_manager'
                        check (status in ('pending_manager','pending_leadership','approved','rejected_by_manager','rejected_by_leadership')),
  manager_id            uuid references public.profiles (id) on delete set null,
  manager_note          text not null default '',
  manager_decided_at    timestamptz,
  leadership_id         uuid references public.profiles (id) on delete set null,
  leadership_note       text not null default '',
  leadership_decided_at timestamptz,
  created_at            timestamptz not null default now()
);
create index if not exists pip_concerns_employee_idx on public.pip_concerns (employee_id, created_at desc);
create index if not exists pip_concerns_status_idx on public.pip_concerns (status, created_at desc);

alter table public.pips enable row level security;
alter table public.pip_goals enable row level security;
alter table public.pip_deliverables enable row level security;
alter table public.pip_notes enable row level security;
alter table public.pip_concerns enable row level security;

drop policy if exists "read own pips" on public.pips;
create policy "read own pips" on public.pips for select using (employee_id = auth.uid() or manager_id = auth.uid());
drop policy if exists "read own pip goals" on public.pip_goals;
create policy "read own pip goals" on public.pip_goals for select
  using (exists (select 1 from public.pips p where p.id = pip_id and (p.employee_id = auth.uid() or p.manager_id = auth.uid())));
drop policy if exists "read own pip deliverables" on public.pip_deliverables;
create policy "read own pip deliverables" on public.pip_deliverables for select
  using (exists (select 1 from public.pips p where p.id = pip_id and (p.employee_id = auth.uid() or p.manager_id = auth.uid())));
drop policy if exists "read own pip notes" on public.pip_notes;
create policy "read own pip notes" on public.pip_notes for select
  using (exists (select 1 from public.pips p where p.id = pip_id and (p.employee_id = auth.uid() or p.manager_id = auth.uid())));
drop policy if exists "read own pip concerns" on public.pip_concerns;
create policy "read own pip concerns" on public.pip_concerns for select using (employee_id = auth.uid() or manager_id = auth.uid());

grant select on public.pips, public.pip_goals, public.pip_deliverables, public.pip_notes, public.pip_concerns to authenticated;
grant all on public.pips, public.pip_goals, public.pip_deliverables, public.pip_notes, public.pip_concerns to service_role;
