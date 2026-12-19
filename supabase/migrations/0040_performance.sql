-- Performance: goals, reviews and appraisal cycles (IP-19). Needs 0001-0039 first. Safe to run more than once.
--  * perf_cycles: an appraisal round opened by HR. stage moves goals -> self -> manager -> leadership -> shared.
--  * perf_reviews: one per person per cycle (their goals approval, self review, manager review, leadership decision).
--  * perf_goals: the person's goals with weight, progress and status.
-- Everything is written by the server (service role). People can read their own rows.

create table if not exists public.perf_cycles (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  start_date  date not null,
  end_date    date not null,
  stage       text not null default 'goals' check (stage in ('goals','self','manager','leadership','shared')),
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  check (end_date >= start_date)
);

create table if not exists public.perf_reviews (
  id                  uuid primary key default gen_random_uuid(),
  cycle_id            uuid not null references public.perf_cycles (id) on delete cascade,
  employee_id         uuid not null references public.profiles (id) on delete cascade,
  manager_id          uuid references public.profiles (id) on delete set null,
  goals_only          boolean not null default false,
  goals_approved_at   timestamptz,
  self_rating         int check (self_rating between 1 and 5),
  self_comment        text not null default '',
  self_done_at        timestamptz,
  ratings             jsonb not null default '{}'::jsonb,
  overall             int check (overall between 1 and 5),
  manager_comment     text not null default '',
  suggestion          text not null default 'none' check (suggestion in ('none','increment','promotion','pip')),
  manager_done_at     timestamptz,
  approved_at         timestamptz,
  approved_by         uuid references public.profiles (id) on delete set null,
  leadership_note     text not null default '',
  created_at          timestamptz not null default now(),
  unique (cycle_id, employee_id)
);
create index if not exists perf_reviews_employee_idx on public.perf_reviews (employee_id, created_at desc);
create index if not exists perf_reviews_manager_idx on public.perf_reviews (manager_id, created_at desc);

create table if not exists public.perf_goals (
  id            uuid primary key default gen_random_uuid(),
  review_id     uuid not null references public.perf_reviews (id) on delete cascade,
  position      int not null default 0,
  title         text not null,
  category      text not null default 'delivery',
  weight        int not null default 0 check (weight between 0 and 100),
  progress      int not null default 0 check (progress between 0 and 100),
  status        text not null default 'not_started' check (status in ('not_started','on_track','at_risk','done')),
  kpi           boolean not null default false,
  manager_note  text not null default '',
  created_at    timestamptz not null default now()
);
create index if not exists perf_goals_idx on public.perf_goals (review_id, position);

alter table public.perf_cycles enable row level security;
alter table public.perf_reviews enable row level security;
alter table public.perf_goals enable row level security;

drop policy if exists "read cycles" on public.perf_cycles;
create policy "read cycles" on public.perf_cycles for select using (auth.uid() is not null);
drop policy if exists "read own reviews" on public.perf_reviews;
create policy "read own reviews" on public.perf_reviews for select using (employee_id = auth.uid() or manager_id = auth.uid());
drop policy if exists "read own perf goals" on public.perf_goals;
create policy "read own perf goals" on public.perf_goals for select
  using (exists (select 1 from public.perf_reviews r where r.id = review_id and (r.employee_id = auth.uid() or r.manager_id = auth.uid())));

grant select on public.perf_cycles, public.perf_reviews, public.perf_goals to authenticated;
grant all on public.perf_cycles, public.perf_reviews, public.perf_goals to service_role;
