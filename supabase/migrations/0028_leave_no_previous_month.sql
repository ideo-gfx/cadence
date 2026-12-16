-- Leave can't be requested for a previous month (was: the last 30 days).
-- HR can still record leave for any date with hr_record_leave.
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

grant execute on function public.request_leave(public.leave_type, date, date, boolean, text) to authenticated, service_role;
