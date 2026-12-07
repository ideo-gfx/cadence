-- HR access, step 1.
--  * HR is a flag on a person, like Admin. Only admins turn it on (People screen).
--    An HR person keeps their own role, manager and daily log.
--  * HR sees everyone's profile, leave requests and leave balances.
--  * HR sees everyone's day status and hours, but not task descriptions or
--    notes: those come only through hr_day_summary() below.
--  * HR edits the leave allowances and company holidays, like admins.
-- Needs 0001-0008 first. Safe to run more than once. Grants are at the end.

-- 1. The flag. ----------------------------------------------------------------
alter table public.profiles
  add column if not exists is_hr boolean not null default false;

create or replace function public.current_is_hr()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_hr and active from public.profiles where id = auth.uid()), false);
$$;

-- 2. Read access. -------------------------------------------------------------
drop policy if exists "hr reads everyone" on public.profiles;
create policy "hr reads everyone"
  on public.profiles for select using (public.current_is_hr());

drop policy if exists "hr reads all leave" on public.leave_requests;
create policy "hr reads all leave"
  on public.leave_requests for select using (public.current_is_hr());

-- One person's balance: now HR can ask for anyone's too.
-- Skipped once 0011 has replaced it with the leave-year version.
do $do$ begin
  if not exists (select 1 from pg_proc where proname = 'leave_balance' and 'adjusted' = any(proargnames)) then
    execute $f$
create or replace function public.leave_balance(p_user uuid default null, p_year int default null)
returns table (leave_type public.leave_type, allowance numeric, used numeric, pending numeric)
language sql stable security definer set search_path = public as $$
  with who as (
    select coalesce(p_user, auth.uid()) as id,
           coalesce(p_year, extract(year from public.team_today())::int) as yr
  )
  select p.leave_type, p.days_per_year,
         coalesce(sum(r.days) filter (where r.state = 'approved'), 0),
         coalesce(sum(r.days) filter (where r.state = 'pending'), 0)
    from public.leave_policy p
    cross join who
    left join public.leave_requests r
      on r.leave_type = p.leave_type and r.user_id = who.id
     and extract(year from r.starts_on) = who.yr
   where who.id = auth.uid() or public.is_in_my_team(who.id) or public.can_review(who.id)
      or public.current_role_is('executive') or public.current_is_admin() or public.current_is_hr()
   group by p.leave_type, p.days_per_year
   order by p.leave_type;
$$;
    $f$;
  end if;
end $do$;

-- Everyone's balances in one go, for HR, admins and leadership.
-- Skipped once 0011 has replaced it with the leave-year version.
do $do$ begin
  if not exists (select 1 from pg_proc where proname = 'leave_balances' and 'adjusted' = any(proargnames)) then
    execute $f$
create or replace function public.leave_balances(p_year int default null)
returns table (user_id uuid, leave_type public.leave_type, allowance numeric, used numeric, pending numeric)
language sql stable security definer set search_path = public as $$
  with yr as (select coalesce(p_year, extract(year from public.team_today())::int) as y)
  select pf.id, p.leave_type, p.days_per_year,
         coalesce(sum(r.days) filter (where r.state = 'approved'), 0),
         coalesce(sum(r.days) filter (where r.state = 'pending'), 0)
    from public.profiles pf
    cross join public.leave_policy p
    cross join yr
    left join public.leave_requests r
      on r.user_id = pf.id and r.leave_type = p.leave_type
     and extract(year from r.starts_on) = yr.y
   where pf.active and pf.role <> 'executive'
     and (public.current_is_hr() or public.current_is_admin() or public.current_role_is('executive'))
   group by pf.id, p.leave_type, p.days_per_year
   order by pf.id, p.leave_type;
$$;
    $f$;
  end if;
end $do$;

-- Day status and hours for everyone in a date range, without task text.
-- HR, admins and leadership get everyone; anyone else gets nothing.
create or replace function public.hr_day_summary(p_from date, p_to date)
returns table (
  user_id uuid, work_date date, status public.day_status, state public.day_state,
  hours numeric, submitted_at timestamptz, leave_request_id uuid
)
language sql stable security definer set search_path = public as $$
  select d.user_id, d.work_date, d.status, d.state,
         coalesce((select sum(t.hours) from public.tasks t where t.day_id = d.id), 0),
         d.submitted_at, d.leave_request_id
    from public.days d
   where d.work_date between p_from and p_to
     and p_to - p_from <= 400
     and (public.current_is_hr() or public.current_is_admin() or public.current_role_is('executive'))
   order by d.work_date, d.user_id;
$$;

-- 3. Leave allowances and company holidays. ----------------------------------
drop policy if exists "hr edits the leave policy" on public.leave_policy;
create policy "hr edits the leave policy"
  on public.leave_policy for update
  using (public.current_is_hr()) with check (public.current_is_hr());

drop policy if exists "hr manages holidays" on public.holidays;
create policy "hr manages holidays"
  on public.holidays for all
  using (public.current_is_hr()) with check (public.current_is_hr());

-- 4. Grants. -------------------------------------------------------------------
grant select, update on public.profiles to authenticated;
grant select, update on public.leave_policy to authenticated;
grant select, insert, update, delete on public.holidays to authenticated;
grant select on public.leave_requests to authenticated;
grant execute on function public.current_is_hr() to authenticated, service_role;
grant execute on function public.leave_balance(uuid, int) to authenticated, service_role;
grant execute on function public.leave_balances(int) to authenticated, service_role;
grant execute on function public.hr_day_summary(date, date) to authenticated, service_role;

-- Tell Supabase's API about the new column and functions straight away.
notify pgrst, 'reload schema';
