-- Phase 0 (v2): close database access gaps. Needs 0001-0048 (0043 for the audit triggers).
-- Safe to run more than once, and safe to run before or after the matching app release.

-- 1. Appraisals and PIPs are read by the app's server only, which checks who may
--    see what (ratings stay hidden until shared, PIP drafts until approved).
--    Dropping the read policies closes the direct API route to these rows.
drop policy if exists "read own reviews" on public.perf_reviews;
drop policy if exists "read own perf goals" on public.perf_goals;
drop policy if exists "read own pips" on public.pips;
drop policy if exists "read own pip goals" on public.pip_goals;
drop policy if exists "read own pip deliverables" on public.pip_deliverables;
drop policy if exists "read own pip notes" on public.pip_notes;
drop policy if exists "read own pip concerns" on public.pip_concerns;

-- 2. Leave helpers: no reading other people's balances through the API.
--    These three are only called from other database functions.
revoke execute on function public.leave_allowance(uuid, public.leave_type, int) from public, anon, authenticated;
revoke execute on function public.leave_adjusted(uuid, public.leave_type, int) from public, anon, authenticated;
revoke execute on function public.on_full_day_leave(uuid, date) from public, anon, authenticated;

-- The app calls leave_left for the signed-in person only.
create or replace function public.leave_left(p_user uuid, p_type public.leave_type, p_year int)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare a numeric;
begin
  if auth.uid() is not null and p_user is distinct from auth.uid() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  a := public.leave_allowance(p_user, p_type, p_year) + public.leave_adjusted(p_user, p_type, p_year);
  if a is null then return null; end if;
  return a - coalesce((
    select sum(days) from public.leave_requests
     where user_id = p_user and leave_type = p_type and state in ('pending', 'approved')
       and public.leave_year_of(starts_on) = p_year), 0);
end $$;
revoke execute on function public.leave_left(uuid, public.leave_type, int) from public, anon;
grant execute on function public.leave_left(uuid, public.leave_type, int) to authenticated, service_role;

-- 3. Rates and budgets: writing them no longer lets a non-billing user read them.
drop policy if exists "project editors write terms" on public.project_billing;
create policy "project editors write terms" on public.project_billing for all
  using (public.current_can_manage_projects() and public.current_sees_billing())
  with check (public.current_can_manage_projects() and public.current_sees_billing());

drop policy if exists "project editors write clients" on public.clients;
create policy "project editors write clients" on public.clients for all
  using (public.current_can_manage_projects() and public.current_sees_billing())
  with check (public.current_can_manage_projects() and public.current_sees_billing());

-- A new timesheet can't arrive already marked as approved by someone.
drop policy if exists "create own day in window" on public.days;
create policy "create own day in window"
  on public.days for insert
  with check (
    user_id = auth.uid()
    and work_date <= public.team_today()
    and state in ('draft', 'submitted')
    and manager_approved_at is null and manager_approved_by is null
    and reviewed_by is null and reviewed_at is null and reported_on is null
  );

-- 4. Utilisation capacity counts only the days a person was employed (QA-006).
--    People who left during the period stay in it.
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
      select pr.id, coalesce(nullif(pr.full_name, ''), pr.email) as nm,
             greatest(coalesce(pr.joined_on, p_from), p_from) as first_day,
             least(coalesce(pr.last_working_day, v_end), v_end) as last_day
        from public.profiles pr
       where (pr.active or pr.last_working_day >= p_from)
         and pr.role <> 'executive'
         and (pr.joined_on is null or pr.joined_on <= v_end)
         and (pr.last_working_day is null or pr.last_working_day >= p_from)
         and (v_all or pr.id = v_me or pr.manager_id = v_me)
    ),
    wd as (select w as day from public.working_days_between(p_from, v_end) w),
    cap as (
      select pe.id as uid,
             ((select count(*) from wd where wd.day between pe.first_day and pe.last_day) * 8
              - coalesce((select sum(case d.status when 'full_day_leave' then 8 when 'half_day_leave' then 4 else 0 end)
                            from public.days d
                           where d.user_id = pe.id and d.work_date between pe.first_day and pe.last_day
                             and d.work_date in (select day from wd)), 0))::numeric as avail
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

-- 5. Appraisal changes go in the audit log. Ratings and comments are never stored,
--    only the fact that they changed.
drop trigger if exists audit_perf_cycles on public.perf_cycles;
create trigger audit_perf_cycles after insert or update on public.perf_cycles
  for each row execute function public.audit_row('performance', 'appraisal_cycle', '', '', 'stage,start_date,end_date', '', '', 'id');

drop trigger if exists audit_perf_reviews on public.perf_reviews;
create trigger audit_perf_reviews after update or delete on public.perf_reviews
  for each row execute function public.audit_row('performance', 'appraisal', 'employee_id', '',
    'goals_approved_at,self_done_at,manager_done_at,approved_at',
    'self_rating,self_comment,ratings,overall,manager_comment,suggestion,leadership_note', '', 'id');

drop trigger if exists audit_perf_goals on public.perf_goals;
create trigger audit_perf_goals after insert or update or delete on public.perf_goals
  for each row execute function public.audit_row('performance', 'appraisal_goal', '', '',
    'weight,status', 'title,category,manager_note', '', 'id');

notify pgrst, 'reload schema';
