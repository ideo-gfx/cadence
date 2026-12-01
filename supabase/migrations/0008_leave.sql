-- Phase 7: leave requests, allowances and company holidays.
--  * People request leave (type, dates, half day, reason). Weekends and
--    company holidays don't count.
--  * The line manager (or their backup approver) approves or declines.
--    People with no manager are approved straight away.
--  * Approved leave fills those days in as leave, already approved, so
--    nobody has to log them. A half day still needs the worked half logged.
-- Safe to run more than once. Grants are at the end.

do $$ begin
  create type public.leave_type as enum ('casual', 'sick', 'earned', 'unpaid');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.leave_state as enum ('pending', 'approved', 'declined', 'cancelled');
exception when duplicate_object then null; end $$;

-- 1. Yearly allowance per type. null = no limit. Admins edit it. -------------
create table if not exists public.leave_policy (
  leave_type     public.leave_type primary key,
  days_per_year  numeric(5, 1) check (days_per_year is null or days_per_year >= 0),
  updated_at     timestamptz not null default now()
);
insert into public.leave_policy (leave_type, days_per_year) values
  ('casual', 12), ('sick', 12), ('earned', 15), ('unpaid', null)
on conflict (leave_type) do nothing;

alter table public.leave_policy enable row level security;
drop policy if exists "signed-in people read the leave policy" on public.leave_policy;
create policy "signed-in people read the leave policy"
  on public.leave_policy for select using (auth.uid() is not null);
drop policy if exists "admins edit the leave policy" on public.leave_policy;
create policy "admins edit the leave policy"
  on public.leave_policy for update
  using (public.current_is_admin()) with check (public.current_is_admin());

-- 2. Company holidays. Admins keep the list. ---------------------------------
create table if not exists public.holidays (
  holiday_date  date primary key,
  name          text not null check (length(trim(name)) > 0)
);

alter table public.holidays enable row level security;
drop policy if exists "signed-in people read holidays" on public.holidays;
create policy "signed-in people read holidays"
  on public.holidays for select using (auth.uid() is not null);
drop policy if exists "admins manage holidays" on public.holidays;
create policy "admins manage holidays"
  on public.holidays for all
  using (public.current_is_admin()) with check (public.current_is_admin());

-- Working days in a range: Monday to Friday, minus company holidays.
create or replace function public.working_days_between(p_from date, p_to date)
returns setof date language sql stable security definer set search_path = public as $$
  select d::date
    from generate_series(p_from, p_to, interval '1 day') as d
   where extract(isodow from d) between 1 and 5
     and not exists (select 1 from public.holidays h where h.holiday_date = d::date);
$$;

-- 3. Requests. ---------------------------------------------------------------
create table if not exists public.leave_requests (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  leave_type   public.leave_type not null,
  starts_on    date not null,
  ends_on      date not null,
  half_day     boolean not null default false,
  days         numeric(5, 1) not null,
  reason       text not null default '',
  state        public.leave_state not null default 'pending',
  reviewed_by  uuid references public.profiles (id) on delete set null,
  reviewed_at  timestamptz,
  review_note  text not null default '',
  created_at   timestamptz not null default now(),
  constraint leave_requests_dates check (ends_on >= starts_on),
  constraint leave_requests_half_one_day check (not half_day or starts_on = ends_on)
);
create index if not exists leave_requests_user_idx on public.leave_requests (user_id, starts_on);
create index if not exists leave_requests_state_idx on public.leave_requests (state);

alter table public.leave_requests enable row level security;
drop policy if exists "read own, team, or all" on public.leave_requests;
create policy "read own, team, or all"
  on public.leave_requests for select
  using (
    user_id = auth.uid()
    or public.is_in_my_team(user_id)
    or public.can_review(user_id)
    or public.current_role_is('executive')
    or public.current_is_admin()
  );
-- No insert/update/delete policies: changes go through the functions below.

-- Days filled in from approved leave remember which request made them.
alter table public.days
  add column if not exists leave_request_id uuid references public.leave_requests (id) on delete set null;

-- Days of each type a person has used (approved) or asked for (pending) in a year.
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
      or public.current_role_is('executive') or public.current_is_admin()
   group by p.leave_type, p.days_per_year
   order by p.leave_type;
$$;

-- Write approved leave into the days it covers.
create or replace function public.apply_leave(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.leave_requests;
  d date;
  v_status public.day_status;
begin
  select * into r from public.leave_requests where id = p_id and state = 'approved';
  if r.id is null then return; end if;
  v_status := case when r.half_day then 'half_day_leave' else 'full_day_leave' end;
  for d in select * from public.working_days_between(r.starts_on, r.ends_on) loop
    insert into public.days (user_id, work_date, status, note, state, submitted_at, reviewed_by, reviewed_at, leave_request_id)
    values (r.user_id, d, v_status, 'On ' || r.leave_type || ' leave',
            case when r.half_day then 'draft'::public.day_state else 'approved'::public.day_state end,
            case when r.half_day then null else now() end,
            case when r.half_day then null else r.reviewed_by end,
            case when r.half_day then null else now() end,
            r.id)
    on conflict (user_id, work_date) do update
       set status = excluded.status,
           state = case when r.half_day then public.days.state else 'approved'::public.day_state end,
           reviewed_by = case when r.half_day then public.days.reviewed_by else r.reviewed_by end,
           reviewed_at = case when r.half_day then public.days.reviewed_at else now() end,
           leave_request_id = r.id,
           updated_at = now()
     -- Never overwrite a day that's already submitted or approved.
     where public.days.state in ('draft', 'returned');
  end loop;
end;
$$;

create or replace function public.request_leave(
  p_type public.leave_type, p_starts date, p_ends date, p_half boolean, p_reason text
) returns public.leave_requests
language plpgsql security definer set search_path = public as $$
declare
  v_days numeric;
  v_allow numeric;
  v_taken numeric;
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
  if extract(year from p_starts) <> extract(year from p_ends) then
    raise exception 'Split leave that crosses into a new year into two requests.';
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

  select days_per_year into v_allow from public.leave_policy where leave_type = p_type;
  if v_allow is not null then
    select coalesce(sum(days), 0) into v_taken from public.leave_requests
     where user_id = auth.uid() and leave_type = p_type and state in ('pending', 'approved')
       and extract(year from starts_on) = extract(year from p_starts);
    if v_taken + v_days > v_allow then
      raise exception 'That''s % day(s), but only % of your % % leave is left.',
        trim_scale(v_days), trim_scale(greatest(v_allow - v_taken, 0)), trim_scale(v_allow), p_type;
    end if;
  end if;

  insert into public.leave_requests (user_id, leave_type, starts_on, ends_on, half_day, days, reason)
  values (auth.uid(), p_type, p_starts, p_ends, coalesce(p_half, false), v_days, trim(coalesce(p_reason, '')))
  returning * into v_row;

  -- Nobody to approve it: approved straight away, like days.
  select manager_id into v_manager from public.profiles where id = auth.uid();
  if v_manager is null then
    update public.leave_requests set state = 'approved', reviewed_at = now() where id = v_row.id
    returning * into v_row;
    perform public.apply_leave(v_row.id);
  end if;
  return v_row;
end;
$$;

create or replace function public.review_leave(p_id uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not p_approve and length(trim(coalesce(p_note, ''))) = 0 then
    raise exception 'Say why you''re declining it.';
  end if;
  update public.leave_requests
     set state = case when p_approve then 'approved'::public.leave_state else 'declined'::public.leave_state end,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(coalesce(p_note, ''))
   where id = p_id and state = 'pending' and public.can_review(user_id);
  if not found then raise exception 'That request isn''t waiting for you any more.'; end if;
  if p_approve then perform public.apply_leave(p_id); end if;
end;
$$;

-- Cancel my own request: any pending one, or approved leave that hasn't started.
-- Days it filled in are cleared again if nothing was logged on them.
create or replace function public.cancel_leave(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  update public.leave_requests set state = 'cancelled'
   where id = p_id and user_id = auth.uid()
     and (state = 'pending' or (state = 'approved' and starts_on > public.team_today()));
  if not found then
    raise exception 'Only pending requests, or approved leave that hasn''t started, can be cancelled.';
  end if;
  delete from public.days d
   where d.leave_request_id = p_id
     and not exists (select 1 from public.tasks t where t.day_id = d.id);
end;
$$;

-- 4. Grants (Supabase's API roles need these for new tables and functions). --
grant select, update on public.leave_policy to authenticated;
grant select, insert, update, delete on public.holidays to authenticated;
grant select on public.leave_requests to authenticated;
grant all on public.leave_policy, public.holidays, public.leave_requests to service_role;
grant execute on function public.working_days_between(date, date) to authenticated, service_role;
grant execute on function public.leave_balance(uuid, int) to authenticated, service_role;
grant execute on function public.request_leave(public.leave_type, date, date, boolean, text) to authenticated, service_role;
grant execute on function public.review_leave(uuid, boolean, text) to authenticated, service_role;
grant execute on function public.cancel_leave(uuid) to authenticated, service_role;
-- apply_leave runs only from the functions above.
revoke execute on function public.apply_leave(uuid) from public, anon, authenticated;
grant execute on function public.apply_leave(uuid) to service_role;

-- Tell Supabase's API about the new tables and functions straight away.
notify pgrst, 'reload schema';
