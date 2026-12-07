-- HR, step 3: leave year, carry-forward, pro-rata, adjustments, leave on
-- someone's behalf, person details, offboarding and an audit trail.
--  * The leave year runs April to March. A year is named by the year it starts
--    in: 2026 = 1 Apr 2026 to 31 Mar 2027. Change leave_year_start_month() to move it.
--  * People who join during a leave year get a share of each allowance by the
--    months left, rounded to the nearest half day.
--  * HR can add or take away days (opening balance, correction, encashment)
--    and carry unused leave into the next year up to each type's cap.
--  * HR can record leave for someone, approve or decline any waiting request,
--    and cancel any leave, always with a note. Every HR change is logged.
--  * People get an employee ID, designation, joining date and last working day.
--    Setting a last working day cancels leave after it; the app deactivates
--    them the night after.
-- Needs 0001-0010 first. Safe to run more than once. Grants are at the end.
-- Additive for the live app: it only adds columns and functions, and the
-- leave functions keep their names and inputs.

-- 1. Person details. ---------------------------------------------------------
alter table public.profiles
  add column if not exists employee_code    text not null default '',
  add column if not exists designation      text not null default '',
  add column if not exists joined_on        date,
  add column if not exists last_working_day date;

-- 2. Leave year. -------------------------------------------------------------
create or replace function public.leave_year_start_month()
returns int language sql immutable as $$ select 4 $$;

-- The leave year a date falls in, named by the calendar year it starts in.
create or replace function public.leave_year_of(d date)
returns int language sql immutable as $$
  select case when extract(month from d)::int >= public.leave_year_start_month()
              then extract(year from d)::int else extract(year from d)::int - 1 end;
$$;

create or replace function public.leave_year_starts(y int)
returns date language sql immutable as $$
  select make_date(y, public.leave_year_start_month(), 1);
$$;

create or replace function public.leave_year_ends(y int)
returns date language sql immutable as $$
  select (make_date(y + 1, public.leave_year_start_month(), 1) - 1)::date;
$$;

-- 3. Carry-forward cap per type. null = doesn't carry forward. ---------------
do $$ begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'leave_policy'
                    and column_name = 'carry_forward_max') then
    alter table public.leave_policy
      add column carry_forward_max numeric(5, 1) check (carry_forward_max is null or carry_forward_max >= 0);
    -- Earned leave carries forward up to 30 days; HR can change it on the Leave screen.
    update public.leave_policy set carry_forward_max = 30 where leave_type = 'earned';
  end if;
end $$;

-- 4. Adjustments. ------------------------------------------------------------
create table if not exists public.leave_adjustments (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  leave_type  public.leave_type not null,
  leave_year  int not null,
  days        numeric(5, 1) not null check (days <> 0),
  kind        text not null check (kind in ('opening', 'carry_forward', 'encashment', 'correction')),
  reason      text not null default '',
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists leave_adjustments_user_idx on public.leave_adjustments (user_id, leave_year);
-- One carry-forward per person, type and year, so running it twice is safe.
create unique index if not exists leave_adjustments_one_carry
  on public.leave_adjustments (user_id, leave_type, leave_year) where kind = 'carry_forward';

alter table public.leave_adjustments enable row level security;
drop policy if exists "read own, team, or all" on public.leave_adjustments;
create policy "read own, team, or all"
  on public.leave_adjustments for select
  using (
    user_id = auth.uid()
    or public.is_in_my_team(user_id)
    or public.can_review(user_id)
    or public.current_role_is('executive')
    or public.current_is_admin()
    or public.current_is_hr()
  );
-- Writes go through the HR functions below.

-- 5. Audit trail. ------------------------------------------------------------
create table if not exists public.hr_audit (
  id         bigint generated always as identity primary key,
  actor_id   uuid references public.profiles (id) on delete set null,
  person_id  uuid references public.profiles (id) on delete set null,
  action     text not null,
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists hr_audit_person_idx on public.hr_audit (person_id, created_at desc);

alter table public.hr_audit enable row level security;
drop policy if exists "hr and admins read the audit trail" on public.hr_audit;
create policy "hr and admins read the audit trail"
  on public.hr_audit for select using (public.current_is_hr() or public.current_is_admin());

create or replace function public.hr_log(p_person uuid, p_action text, p_detail jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.hr_audit (actor_id, person_id, action, detail)
  values (auth.uid(), p_person, p_action, coalesce(p_detail, '{}'::jsonb));
$$;

create or replace function public.require_hr()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not (public.current_is_hr() or public.current_is_admin()) then
    raise exception 'Only HR or an admin can do this.';
  end if;
end;
$$;

-- 6. Allowances and balances. ------------------------------------------------
-- A person's allowance of a type in a leave year: the policy, cut by the
-- months left if they joined during it. null = no limit.
create or replace function public.leave_allowance(p_user uuid, p_type public.leave_type, p_year int)
returns numeric language sql stable security definer set search_path = public as $$
  select case
    when p.days_per_year is null then null
    when pf.joined_on is null or pf.joined_on <= public.leave_year_starts(p_year) then p.days_per_year
    when pf.joined_on > public.leave_year_ends(p_year) then 0
    else round(p.days_per_year * (12 - (
           (extract(year from pf.joined_on)::int * 12 + extract(month from pf.joined_on)::int)
         - (p_year * 12 + public.leave_year_start_month()))) / 12.0 * 2) / 2
  end::numeric(5, 1)
  from public.leave_policy p
  left join public.profiles pf on pf.id = p_user
  where p.leave_type = p_type;
$$;

create or replace function public.leave_adjusted(p_user uuid, p_type public.leave_type, p_year int)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(days), 0) from public.leave_adjustments
   where user_id = p_user and leave_type = p_type and leave_year = p_year;
$$;

-- Same name and inputs as before. p_year is now a leave year (April start).
-- allowance already includes adjustments, so "left" = allowance - used - pending.
drop function if exists public.leave_balance(uuid, int);
create function public.leave_balance(p_user uuid default null, p_year int default null)
returns table (leave_type public.leave_type, allowance numeric, used numeric, pending numeric,
               base numeric, adjusted numeric)
language sql stable security definer set search_path = public as $$
  with who as (
    select coalesce(p_user, auth.uid()) as id,
           coalesce(p_year, public.leave_year_of(public.team_today())) as yr
  )
  select p.leave_type,
         case when p.days_per_year is null then null
              else public.leave_allowance(who.id, p.leave_type, who.yr)
                   + public.leave_adjusted(who.id, p.leave_type, who.yr) end,
         coalesce(sum(r.days) filter (where r.state = 'approved'), 0),
         coalesce(sum(r.days) filter (where r.state = 'pending'), 0),
         public.leave_allowance(who.id, p.leave_type, who.yr),
         public.leave_adjusted(who.id, p.leave_type, who.yr)
    from public.leave_policy p
    cross join who
    left join public.leave_requests r
      on r.leave_type = p.leave_type and r.user_id = who.id
     and public.leave_year_of(r.starts_on) = who.yr
   where who.id = auth.uid() or public.is_in_my_team(who.id) or public.can_review(who.id)
      or public.current_role_is('executive') or public.current_is_admin() or public.current_is_hr()
   group by p.leave_type, p.days_per_year, who.id, who.yr
   order by p.leave_type;
$$;

drop function if exists public.leave_balances(int);
create function public.leave_balances(p_year int default null)
returns table (user_id uuid, leave_type public.leave_type, allowance numeric, used numeric, pending numeric,
               base numeric, adjusted numeric)
language sql stable security definer set search_path = public as $$
  with yr as (select coalesce(p_year, public.leave_year_of(public.team_today())) as y)
  select pf.id, p.leave_type,
         case when p.days_per_year is null then null
              else public.leave_allowance(pf.id, p.leave_type, yr.y)
                   + public.leave_adjusted(pf.id, p.leave_type, yr.y) end,
         coalesce(sum(r.days) filter (where r.state = 'approved'), 0),
         coalesce(sum(r.days) filter (where r.state = 'pending'), 0),
         public.leave_allowance(pf.id, p.leave_type, yr.y),
         public.leave_adjusted(pf.id, p.leave_type, yr.y)
    from public.profiles pf
    cross join public.leave_policy p
    cross join yr
    left join public.leave_requests r
      on r.user_id = pf.id and r.leave_type = p.leave_type
     and public.leave_year_of(r.starts_on) = yr.y
   where pf.active and pf.role <> 'executive'
     and (public.current_is_hr() or public.current_is_admin() or public.current_role_is('executive'))
   group by pf.id, p.leave_type, p.days_per_year, yr.y
   order by pf.id, p.leave_type;
$$;

-- Days left of a type in a leave year, or null for no limit (approved + pending count).
create or replace function public.leave_left(p_user uuid, p_type public.leave_type, p_year int)
returns numeric language sql stable security definer set search_path = public as $$
  select case when a is null then null else a - coalesce((
           select sum(days) from public.leave_requests
            where user_id = p_user and leave_type = p_type and state in ('pending', 'approved')
              and public.leave_year_of(starts_on) = p_year), 0) end
    from (select public.leave_allowance(p_user, p_type, p_year)
               + public.leave_adjusted(p_user, p_type, p_year) as a) x;
$$;

-- 7. Requesting leave: same as 0008, but by leave year and with adjustments.
create or replace function public.request_leave(
  p_type public.leave_type, p_starts date, p_ends date, p_half boolean, p_reason text
) returns public.leave_requests
language plpgsql security definer set search_path = public as $$
declare
  v_days numeric;
  v_left numeric;
  v_row public.leave_requests;
  v_manager uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_starts is null or p_ends is null or p_ends < p_starts then
    raise exception 'The end date must be on or after the start date.';
  end if;
  if coalesce(p_half, false) and p_starts <> p_ends then
    raise exception 'A half day has to be a single date.';
  end if;
  if p_starts < public.team_today() - 30 then
    raise exception 'You can only request leave from the last 30 days onwards.';
  end if;
  if public.leave_year_of(p_starts) <> public.leave_year_of(p_ends) then
    raise exception 'The leave year starts on 1 April. Split leave that crosses it into two requests.';
  end if;

  select count(*) into v_days from public.working_days_between(p_starts, p_ends);
  if v_days = 0 then raise exception 'Those dates are all weekends or holidays.'; end if;
  if coalesce(p_half, false) then v_days := 0.5; end if;

  if exists (
    select 1 from public.leave_requests
     where user_id = auth.uid() and state in ('pending', 'approved')
       and starts_on <= p_ends and ends_on >= p_starts) then
    raise exception 'You already have leave booked on some of those dates.';
  end if;

  v_left := public.leave_left(auth.uid(), p_type, public.leave_year_of(p_starts));
  if v_left is not null and v_days > v_left then
    raise exception 'That''s % day(s), but only % day(s) of your % leave are left this leave year.',
      trim_scale(v_days), trim_scale(greatest(v_left, 0)), p_type;
  end if;

  insert into public.leave_requests (user_id, leave_type, starts_on, ends_on, half_day, days, reason)
  values (auth.uid(), p_type, p_starts, p_ends, coalesce(p_half, false), v_days, trim(coalesce(p_reason, '')))
  returning * into v_row;

  select manager_id into v_manager from public.profiles where id = auth.uid();
  if v_manager is null then
    update public.leave_requests set state = 'approved', reviewed_at = now() where id = v_row.id
    returning * into v_row;
    perform public.apply_leave(v_row.id);
  end if;
  return v_row;
end;
$$;

-- 8. HR leave actions. -------------------------------------------------------
-- Record leave for someone, any date, already approved. Allowances aren't
-- enforced (HR may be recording leave that was already taken); the screen warns.
create or replace function public.hr_record_leave(
  p_user uuid, p_type public.leave_type, p_starts date, p_ends date, p_half boolean, p_reason text
) returns public.leave_requests
language plpgsql security definer set search_path = public as $$
declare
  v_days numeric;
  v_row public.leave_requests;
begin
  perform public.require_hr();
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'That person wasn''t found.'; end if;
  if p_starts is null or p_ends is null or p_ends < p_starts then
    raise exception 'The end date must be on or after the start date.';
  end if;
  if coalesce(p_half, false) and p_starts <> p_ends then raise exception 'A half day has to be a single date.'; end if;
  if public.leave_year_of(p_starts) <> public.leave_year_of(p_ends) then
    raise exception 'The leave year starts on 1 April. Split leave that crosses it into two.';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'Add a note saying why HR is recording it.'; end if;
  select count(*) into v_days from public.working_days_between(p_starts, p_ends);
  if v_days = 0 then raise exception 'Those dates are all weekends or holidays.'; end if;
  if coalesce(p_half, false) then v_days := 0.5; end if;
  if exists (
    select 1 from public.leave_requests
     where user_id = p_user and state in ('pending', 'approved')
       and starts_on <= p_ends and ends_on >= p_starts) then
    raise exception 'They already have leave on some of those dates.';
  end if;

  insert into public.leave_requests (user_id, leave_type, starts_on, ends_on, half_day, days, reason,
                                     state, reviewed_by, reviewed_at, review_note)
  values (p_user, p_type, p_starts, p_ends, coalesce(p_half, false), v_days, trim(p_reason),
          'approved', auth.uid(), now(), 'Recorded by HR')
  returning * into v_row;
  perform public.apply_leave(v_row.id);
  perform public.hr_log(p_user, 'leave_recorded',
    jsonb_build_object('request', v_row.id, 'type', p_type, 'from', p_starts, 'to', p_ends, 'days', v_days, 'note', trim(p_reason)));
  return v_row;
end;
$$;

-- Approve or decline any waiting request, with a note.
create or replace function public.hr_decide_leave(p_id uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
begin
  perform public.require_hr();
  if length(trim(coalesce(p_note, ''))) = 0 then raise exception 'Add a note for the record.'; end if;
  update public.leave_requests
     set state = case when p_approve then 'approved'::public.leave_state else 'declined'::public.leave_state end,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(p_note)
   where id = p_id and state = 'pending'
  returning user_id into v_user;
  if v_user is null then raise exception 'That request isn''t waiting any more.'; end if;
  if p_approve then perform public.apply_leave(p_id); end if;
  perform public.hr_log(v_user, case when p_approve then 'leave_approved' else 'leave_declined' end,
    jsonb_build_object('request', p_id, 'note', trim(p_note)));
end;
$$;

-- Cancel any waiting or approved leave, even after it started. Days it filled
-- in are cleared if nothing was logged on them.
create or replace function public.hr_cancel_leave(p_id uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
begin
  perform public.require_hr();
  if length(trim(coalesce(p_note, ''))) = 0 then raise exception 'Say why it''s being cancelled.'; end if;
  update public.leave_requests
     set state = 'cancelled', review_note = trim(p_note), reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_id and state in ('pending', 'approved')
  returning user_id into v_user;
  if v_user is null then raise exception 'Only waiting or approved leave can be cancelled.'; end if;
  delete from public.days d
   where d.leave_request_id = p_id
     and not exists (select 1 from public.tasks t where t.day_id = d.id);
  perform public.hr_log(v_user, 'leave_cancelled', jsonb_build_object('request', p_id, 'note', trim(p_note)));
end;
$$;

-- Add or take away days of a type in a leave year.
create or replace function public.hr_adjust_leave(
  p_user uuid, p_type public.leave_type, p_year int, p_days numeric, p_kind text, p_reason text
) returns public.leave_adjustments
language plpgsql security definer set search_path = public as $$
declare
  v_row public.leave_adjustments;
begin
  perform public.require_hr();
  if p_days is null or p_days = 0 or mod(p_days * 2, 1) <> 0 then
    raise exception 'Use whole or half days, like 2 or -1.5.';
  end if;
  if p_kind not in ('opening', 'encashment', 'correction') then raise exception 'Pick what kind of change this is.'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'Add a reason.'; end if;
  insert into public.leave_adjustments (user_id, leave_type, leave_year, days, kind, reason, created_by)
  values (p_user, p_type, p_year, p_days, p_kind, trim(p_reason), auth.uid())
  returning * into v_row;
  perform public.hr_log(p_user, 'leave_adjusted',
    jsonb_build_object('type', p_type, 'year', p_year, 'days', p_days, 'kind', p_kind, 'reason', trim(p_reason)));
  return v_row;
end;
$$;

-- Carry unused leave from the year before p_to_year into p_to_year, up to
-- each type's cap. Running it again updates the amounts.
create or replace function public.hr_carry_forward(p_to_year int)
returns int language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  perform public.require_hr();
  with src as (
    select pf.id as user_id, p.leave_type, p.carry_forward_max as cap,
           public.leave_allowance(pf.id, p.leave_type, p_to_year - 1)
           + public.leave_adjusted(pf.id, p.leave_type, p_to_year - 1)
           - coalesce((select sum(r.days) from public.leave_requests r
                        where r.user_id = pf.id and r.leave_type = p.leave_type and r.state = 'approved'
                          and public.leave_year_of(r.starts_on) = p_to_year - 1), 0) as left_over
      from public.profiles pf
      cross join public.leave_policy p
     where pf.active and pf.role <> 'executive'
       and p.days_per_year is not null and p.carry_forward_max is not null
  ), amounts as (
    select user_id, leave_type, least(greatest(left_over, 0), cap) as days from src
  ), cleared as (
    -- Nothing to carry: remove an earlier carry-forward for that type.
    delete from public.leave_adjustments a
     using amounts m
     where a.kind = 'carry_forward' and a.leave_year = p_to_year
       and a.user_id = m.user_id and a.leave_type = m.leave_type and m.days = 0
  )
  insert into public.leave_adjustments (user_id, leave_type, leave_year, days, kind, reason, created_by)
  select user_id, leave_type, p_to_year, days, 'carry_forward', 'Carried forward from ' || (p_to_year - 1), auth.uid()
    from amounts where days > 0
  on conflict (user_id, leave_type, leave_year) where kind = 'carry_forward'
  do update set days = excluded.days, created_by = excluded.created_by, created_at = now();
  get diagnostics n = row_count;
  perform public.hr_log(null, 'carry_forward', jsonb_build_object('to_year', p_to_year, 'rows', n));
  return n;
end;
$$;

-- 9. Person details and offboarding. -----------------------------------------
-- Setting a last working day cancels leave that starts after it. The app's
-- nightly job deactivates the person once the day has passed.
create or replace function public.hr_update_person(
  p_id uuid, p_code text, p_designation text, p_joined date, p_last_day date
) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_old public.profiles;
  v_cancelled int := 0;
begin
  perform public.require_hr();
  select * into v_old from public.profiles where id = p_id;
  if v_old.id is null then raise exception 'That person wasn''t found.'; end if;
  if p_last_day is not null and p_joined is not null and p_last_day < p_joined then
    raise exception 'The last working day can''t be before the joining date.';
  end if;
  if p_last_day is not null and p_id = auth.uid() then
    raise exception 'Ask another HR person or an admin to set your own last working day.';
  end if;

  update public.profiles
     set employee_code = trim(coalesce(p_code, '')),
         designation = trim(coalesce(p_designation, '')),
         joined_on = p_joined,
         last_working_day = p_last_day
   where id = p_id;

  if p_last_day is not null then
    with gone as (
      update public.leave_requests
         set state = 'cancelled', review_note = 'Cancelled: after last working day',
             reviewed_by = auth.uid(), reviewed_at = now()
       where user_id = p_id and state in ('pending', 'approved') and starts_on > p_last_day
      returning id
    ), cleared as (
      delete from public.days d using gone
       where d.leave_request_id = gone.id
         and not exists (select 1 from public.tasks t where t.day_id = d.id)
    )
    select count(*) into v_cancelled from gone;
  end if;

  perform public.hr_log(p_id, 'person_updated', jsonb_build_object(
    'employee_code', trim(coalesce(p_code, '')), 'designation', trim(coalesce(p_designation, '')),
    'joined_on', p_joined, 'last_working_day', p_last_day,
    'previous_last_working_day', v_old.last_working_day, 'leave_cancelled', v_cancelled));
  return v_cancelled;
end;
$$;

-- 10. Grants. ------------------------------------------------------------------
grant select on public.leave_adjustments, public.hr_audit to authenticated;
grant all on public.leave_adjustments, public.hr_audit to service_role;
grant execute on function public.leave_year_start_month() to authenticated, service_role;
grant execute on function public.leave_year_of(date) to authenticated, service_role;
grant execute on function public.leave_year_starts(int) to authenticated, service_role;
grant execute on function public.leave_year_ends(int) to authenticated, service_role;
grant execute on function public.leave_allowance(uuid, public.leave_type, int) to authenticated, service_role;
grant execute on function public.leave_adjusted(uuid, public.leave_type, int) to authenticated, service_role;
grant execute on function public.leave_left(uuid, public.leave_type, int) to authenticated, service_role;
grant execute on function public.leave_balance(uuid, int) to authenticated, service_role;
grant execute on function public.leave_balances(int) to authenticated, service_role;
grant execute on function public.request_leave(public.leave_type, date, date, boolean, text) to authenticated, service_role;
grant execute on function public.hr_record_leave(uuid, public.leave_type, date, date, boolean, text) to authenticated, service_role;
grant execute on function public.hr_decide_leave(uuid, boolean, text) to authenticated, service_role;
grant execute on function public.hr_cancel_leave(uuid, text) to authenticated, service_role;
grant execute on function public.hr_adjust_leave(uuid, public.leave_type, int, numeric, text, text) to authenticated, service_role;
grant execute on function public.hr_carry_forward(int) to authenticated, service_role;
grant execute on function public.hr_update_person(uuid, text, text, date, date) to authenticated, service_role;
grant execute on function public.require_hr() to authenticated, service_role;
-- Only the functions above write the audit trail.
revoke execute on function public.hr_log(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.hr_log(uuid, text, jsonb) to service_role;

notify pgrst, 'reload schema';
