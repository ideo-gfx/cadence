-- Project billing and utilisation (roadmap #7).
-- Clients, per-project billing terms (kept in their own table so rates and
-- budgets are not readable by everyone who can read projects), and two report
-- functions: budget vs actual per project, and utilisation per person.

create table if not exists public.clients (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index if not exists clients_name_key on public.clients (lower(name));

do $$ begin
  create type public.billing_type as enum ('fixed', 'hourly', 'internal');
exception when duplicate_object then null; end $$;

-- One row per project. No row means internal / non-billable.
create table if not exists public.project_billing (
  project_id     uuid primary key references public.projects (id) on delete cascade,
  client_id      uuid references public.clients (id) on delete set null,
  billing_type   public.billing_type not null default 'internal',
  budget_hours   numeric(9, 2) check (budget_hours is null or budget_hours >= 0),
  budget_amount  numeric(14, 2) check (budget_amount is null or budget_amount >= 0),
  rate           numeric(12, 2) check (rate is null or rate >= 0),   -- per hour, for hourly projects
  starts_on      date,
  ends_on        date,
  updated_at     timestamptz not null default now()
);

-- Who may see billing terms and reports with rupee values.
create or replace function public.current_sees_billing()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select is_admin or role in ('manager', 'executive') from public.profiles where id = auth.uid() and active),
    false);
$$;

alter table public.clients enable row level security;
alter table public.project_billing enable row level security;

drop policy if exists "billing viewers read clients" on public.clients;
create policy "billing viewers read clients" on public.clients for select
  using (public.current_sees_billing() or public.current_is_hr());
drop policy if exists "project editors write clients" on public.clients;
create policy "project editors write clients" on public.clients for all
  using (public.current_can_manage_projects()) with check (public.current_can_manage_projects());

drop policy if exists "billing viewers read terms" on public.project_billing;
create policy "billing viewers read terms" on public.project_billing for select
  using (public.current_sees_billing());
drop policy if exists "project editors write terms" on public.project_billing;
create policy "project editors write terms" on public.project_billing for all
  using (public.current_can_manage_projects()) with check (public.current_can_manage_projects());

grant select, insert, update, delete on public.clients to authenticated;
grant select, insert, update, delete on public.project_billing to authenticated;
grant all on public.clients, public.project_billing to service_role;
grant execute on function public.current_sees_billing() to authenticated, service_role;

-- Budget vs actual per project. Hours count submitted and approved days only.
-- HR sees hours but never rupee terms (amounts come back null).
create or replace function public.billing_projects(p_from date, p_to date)
returns table (
  project_id uuid, project text, client text, billing_type public.billing_type,
  period_hours numeric, total_hours numeric,
  budget_hours numeric, budget_amount numeric, rate numeric, active boolean
)
language plpgsql stable security definer set search_path = public as $$
declare v_money boolean := public.current_sees_billing();
begin
  if not (v_money or public.current_is_hr()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
    select p.id, p.name::text, c.name::text,
           coalesce(b.billing_type, 'internal'::public.billing_type),
           coalesce(sum(t.hours) filter (where d.work_date between p_from and p_to), 0)::numeric,
           coalesce(sum(t.hours) filter (where d.work_date <= p_to), 0)::numeric,
           b.budget_hours::numeric,
           case when v_money then b.budget_amount end::numeric,
           case when v_money then b.rate end::numeric,
           p.active
      from public.projects p
      left join public.project_billing b on b.project_id = p.id
      left join public.clients c on c.id = b.client_id
      left join public.tasks t on t.project_id = p.id
      left join public.days d on d.id = t.day_id and d.state in ('submitted', 'approved')
     group by p.id, p.name, c.name, b.billing_type, b.budget_hours, b.budget_amount, b.rate, p.active;
end $$;

-- Utilisation per person: billable hours over available hours. Available =
-- working days (Mon to Fri, minus company holidays) x 8 h, minus approved-day
-- leave. A person sees only themselves, a manager their reports too.
create or replace function public.billing_utilisation(p_from date, p_to date)
returns table (user_id uuid, name text, available numeric, billable numeric, non_billable numeric)
language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_all boolean := public.current_is_admin() or public.current_is_hr() or public.current_role_is('executive');
  v_end date := least(p_to, public.team_today());
begin
  if v_me is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query
    with people as (
      select pr.id, coalesce(nullif(pr.full_name, ''), pr.email) as nm
        from public.profiles pr
       where pr.active and pr.role <> 'executive'
         and (v_all or pr.id = v_me or pr.manager_id = v_me)
    ),
    wd as (select w as day from public.working_days_between(p_from, v_end) w),
    cap as (
      select pe.id as uid,
             ((select count(*) from wd) * 8
              - coalesce((select sum(case d.status when 'full_day_leave' then 8 when 'half_day_leave' then 4 else 0 end)
                            from public.days d
                           where d.user_id = pe.id and d.work_date in (select day from wd)), 0))::numeric as avail
        from people pe
    ),
    hrs as (
      select d.user_id as uid,
             sum(t.hours) filter (where coalesce(b.billing_type, 'internal') <> 'internal') as bill,
             sum(t.hours) filter (where coalesce(b.billing_type, 'internal') = 'internal') as nonbill
        from public.tasks t
        join public.days d on d.id = t.day_id and d.state in ('submitted', 'approved')
        left join public.project_billing b on b.project_id = t.project_id
       where d.work_date between p_from and v_end
       group by d.user_id
    )
    select pe.id, pe.nm::text, greatest(c.avail, 0), coalesce(h.bill, 0)::numeric, coalesce(h.nonbill, 0)::numeric
      from people pe
      join cap c on c.uid = pe.id
      left join hrs h on h.uid = pe.id
     order by pe.nm;
end $$;

grant execute on function public.billing_projects(date, date) to authenticated, service_role;
grant execute on function public.billing_utilisation(date, date) to authenticated, service_role;
