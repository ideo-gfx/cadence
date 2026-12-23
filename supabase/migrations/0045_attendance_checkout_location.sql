-- Attendance: record where someone checked OUT, separately from where they
-- checked in. Only the place name, distance and mode are stored, never
-- coordinates. Needs 0020, 0024 and 0030. Safe to run more than once.
-- Grants are at the end.

alter table public.attendance_punches
  add column if not exists out_location_status text,
  add column if not exists out_work_mode text,
  add column if not exists out_distance_m int,
  add column if not exists out_accuracy_m int,
  add column if not exists out_place text;

-- The function gains parameters (all optional), so replace the old one.
drop function if exists public.check_out();

create or replace function public.check_out(
  p_lat double precision default null, p_lng double precision default null,
  p_accuracy double precision default null, p_location text default null,
  p_place text default null
) returns public.attendance_punches
language plpgsql security definer set search_path = public as $$
declare
  s public.attendance_settings;
  v_row public.attendance_punches;
  v_status text := case when p_location in ('denied', 'unavailable') then p_location when p_location = 'ok' then 'ok' else null end;
  v_mode text := null;
  v_dist int;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if public.on_full_day_leave(auth.uid(), public.team_today()) then
    raise exception 'You are on approved leave today, so check-out is switched off.';
  end if;
  if v_status = 'ok' then
    if p_lat is null or p_lng is null then
      v_status := 'unavailable';
    else
      select * into s from public.attendance_settings where id = 1;
      v_mode := 'unknown';
      if s.office_lat is not null and s.office_lng is not null then
        v_dist := round(public.distance_m(p_lat, p_lng, s.office_lat, s.office_lng));
        v_mode := case when v_dist <= s.radius_m then 'office' else 'wfh' end;
      end if;
    end if;
  end if;
  perform public.close_break(auth.uid(), public.team_today());
  update public.attendance_punches
     set check_out_at = now(),
         out_location_status = v_status, out_work_mode = v_mode, out_distance_m = v_dist,
         out_accuracy_m = case when v_status = 'ok' then round(p_accuracy) end,
         out_place = case when v_status = 'ok' then nullif(left(trim(coalesce(p_place, '')), 120), '') end
   where user_id = auth.uid() and work_date = public.team_today() and check_in_at is not null
  returning * into v_row;
  if not found then raise exception 'Check in first.'; end if;
  return v_row;
end $$;

grant execute on function public.check_out(double precision, double precision, double precision, text, text) to authenticated;
