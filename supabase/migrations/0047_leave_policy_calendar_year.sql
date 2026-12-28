-- Match the Ideo Graphics leave policy:
--  * The leave year is 1 January to 31 December (was April to March).
--  * Earned 12 days a year, carrying forward up to 24. Casual 12 and sick 12
--    don't carry forward.
-- Safe to run more than once. BA and GA share this database, so run it when the
-- matching app change is live on both.

create or replace function public.leave_year_start_month()
returns int language sql immutable as $$ select 1 $$;

update public.leave_policy p
   set days_per_year = v.days, carry_forward_max = v.cap, updated_at = now()
  from (values ('casual'::public.leave_type, 12, null::numeric),
               ('sick'::public.leave_type, 12, null),
               ('earned'::public.leave_type, 12, 24)) as v(t, days, cap)
 where p.leave_type = v.t;

-- Same as before; only the leave-year message changes.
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
  if p_starts < date_trunc('month', public.team_today())::date then
    raise exception 'Leave can''t be requested for a previous month. Ask HR to record it for you.';
  end if;
  if public.leave_year_of(p_starts) <> public.leave_year_of(p_ends) then
    raise exception 'The leave year starts on 1 January. Split leave that crosses it into two requests.';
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

  -- No reporting manager: the request goes straight to HR. With no HR person set
  -- up either, it's approved on the spot, as before.
  select manager_id into v_manager from public.profiles where id = auth.uid();
  if v_manager is null and not exists (select 1 from public.profiles where is_hr and active and id <> auth.uid()) then
    update public.leave_requests set state = 'approved', reviewed_at = now() where id = v_row.id
    returning * into v_row;
    perform public.apply_leave(v_row.id);
  end if;
  return v_row;
end;
$$;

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
    raise exception 'The leave year starts on 1 January. Split leave that crosses it into two.';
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

grant execute on function public.leave_year_start_month() to authenticated, service_role;
grant execute on function public.request_leave(public.leave_type, date, date, boolean, text) to authenticated, service_role;
grant execute on function public.hr_record_leave(uuid, public.leave_type, date, date, boolean, text) to authenticated, service_role;

notify pgrst, 'reload schema';
