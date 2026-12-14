-- Attendance: remember the place name of a check-in (for example
-- "Muzhappilangad, Kannur"), looked up from the location at check-in.
-- Only the place name is stored, never coordinates.
-- Needs 0020 first. Safe to run more than once. Grants are at the end.

alter table public.attendance_punches add column if not exists place text;

-- The function gains a parameter, so replace the old one.
drop function if exists public.check_in(double precision, double precision, double precision, text);

create or replace function public.check_in(
  p_lat double precision default null, p_lng double precision default null,
  p_accuracy double precision default null, p_location text default 'ok',
  p_place text default null
) returns public.attendance_punches
language plpgsql security definer set search_path = public as $$
declare
  s public.attendance_settings;
  v_today date := public.team_today();
  v_mode text := 'unknown';
  v_status text := case when p_location in ('denied', 'unavailable') then p_location else 'ok' end;
  v_dist int;
  v_row public.attendance_punches;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if exists (select 1 from public.attendance_punches where user_id = auth.uid() and work_date = v_today and check_in_at is not null) then
    raise exception 'You have already checked in today.';
  end if;
  select * into s from public.attendance_settings where id = 1;
  if v_status = 'ok' then
    if p_lat is null or p_lng is null then
      v_status := 'unavailable';
    elsif s.office_lat is null or s.office_lng is null then
      v_mode := 'unknown';
    else
      v_dist := round(public.distance_m(p_lat, p_lng, s.office_lat, s.office_lng));
      -- A reading wider than the radius plus its own error margin can't say "office".
      v_mode := case when v_dist <= s.radius_m then 'office' else 'wfh' end;
    end if;
  end if;
  insert into public.attendance_punches (user_id, work_date, check_in_at, work_mode, location_status, distance_m, accuracy_m, place)
  values (auth.uid(), v_today, now(), v_mode, v_status, v_dist, round(p_accuracy), nullif(left(trim(coalesce(p_place, '')), 120), ''))
  on conflict (user_id, work_date) do update
    set check_in_at = excluded.check_in_at, work_mode = excluded.work_mode,
        location_status = excluded.location_status, distance_m = excluded.distance_m, accuracy_m = excluded.accuracy_m, place = excluded.place
  returning * into v_row;
  return v_row;
end $$;

grant execute on function public.check_in(double precision, double precision, double precision, text, text) to authenticated;
