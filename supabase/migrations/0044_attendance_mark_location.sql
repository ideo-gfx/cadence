-- Attendance: "Mark location" lets someone whose check-in had no location
-- (blocked or unavailable) share it afterwards. Only fills in a punch whose
-- location was not shared; a punch with a good location is never changed.
-- Needs 0020 and 0024. Safe to run more than once. Grants are at the end.

create or replace function public.mark_location(
  p_lat double precision, p_lng double precision,
  p_accuracy double precision default null, p_place text default null
) returns public.attendance_punches
language plpgsql security definer set search_path = public as $$
declare
  s public.attendance_settings;
  v_today date := public.team_today();
  v_mode text := 'unknown';
  v_dist int;
  v_row public.attendance_punches;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_lat is null or p_lng is null then raise exception 'No location received.'; end if;
  select * into v_row from public.attendance_punches
    where user_id = auth.uid() and work_date = v_today and check_in_at is not null;
  if not found then raise exception 'You have not checked in today.'; end if;
  if v_row.location_status = 'ok' then raise exception 'Your location is already marked.'; end if;
  select * into s from public.attendance_settings where id = 1;
  if s.office_lat is not null and s.office_lng is not null then
    v_dist := round(public.distance_m(p_lat, p_lng, s.office_lat, s.office_lng));
    v_mode := case when v_dist <= s.radius_m then 'office' else 'wfh' end;
  end if;
  update public.attendance_punches
    set work_mode = v_mode, location_status = 'ok', distance_m = v_dist, accuracy_m = round(p_accuracy),
        place = nullif(left(trim(coalesce(p_place, '')), 120), '')
    where id = v_row.id
    returning * into v_row;
  return v_row;
end $$;

grant execute on function public.mark_location(double precision, double precision, double precision, text) to authenticated;
