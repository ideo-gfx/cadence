-- Attendance: check-in / check-out with an Office or Work from home mark taken
-- from the browser's location, plus regularisation requests.
--  * attendance_settings: one row. Office pin, radius, shift and grace. HR and admins edit.
--  * attendance_punches: one row per person per day. Only the result and the
--    distance are stored, never the person's coordinates.
--  * attendance_regularisations: a person asks to fix a missed or wrong punch;
--    their manager (or HR/admin when they have none) approves.
-- Needs 0001-0019 first. Safe to run more than once. Grants are at the end.

-- 1. Settings. -----------------------------------------------------------------
create table if not exists public.attendance_settings (
  id           int primary key default 1 check (id = 1),
  office_name  text not null default 'Office',
  office_lat   double precision,
  office_lng   double precision,
  radius_m     int not null default 300 check (radius_m between 20 and 5000),
  shift_start  time not null default '10:00',
  shift_end    time not null default '18:00',
  grace_min    int not null default 15 check (grace_min between 0 and 120),
  updated_at   timestamptz not null default now()
);
insert into public.attendance_settings (id, office_name, office_lat, office_lng, shift_end)
values (1, 'Cadence office', 10.0057573, 76.3453658, '18:00')
on conflict (id) do nothing;
alter table public.attendance_settings enable row level security;
drop policy if exists "everyone reads attendance settings" on public.attendance_settings;
create policy "everyone reads attendance settings" on public.attendance_settings for select
  using (auth.uid() is not null);
drop policy if exists "hr edits attendance settings" on public.attendance_settings;
create policy "hr edits attendance settings" on public.attendance_settings for all
  using (public.current_is_admin() or public.current_is_hr())
  with check (public.current_is_admin() or public.current_is_hr());

-- 2. Punches. ------------------------------------------------------------------
create table if not exists public.attendance_punches (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles (id) on delete cascade,
  work_date        date not null,
  check_in_at      timestamptz,
  check_out_at     timestamptz,
  work_mode        text not null default 'unknown' check (work_mode in ('office', 'wfh', 'unknown')),
  -- ok = location read; denied = person blocked it; unavailable = no usable reading.
  location_status  text not null default 'ok' check (location_status in ('ok', 'denied', 'unavailable')),
  distance_m       int,
  accuracy_m       int,
  regularised      boolean not null default false,
  created_at       timestamptz not null default now(),
  unique (user_id, work_date)
);
create index if not exists attendance_punches_date_idx on public.attendance_punches (work_date);
alter table public.attendance_punches enable row level security;
drop policy if exists "read own team or all punches" on public.attendance_punches;
create policy "read own team or all punches" on public.attendance_punches for select
  using (
    user_id = auth.uid()
    or public.current_is_admin() or public.current_is_hr() or public.current_role_is('executive')
    or exists (select 1 from public.profiles p where p.id = user_id and p.manager_id = auth.uid())
    or public.can_review(user_id)
  );
-- No insert/update/delete policies: changes go through the functions below.

-- Distance in metres between two points (haversine).
create or replace function public.distance_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)));
$$;

-- Check in for today (IST). Pass the location reading, or p_location 'denied' /
-- 'unavailable' with no coordinates. Returns the day's row.
create or replace function public.check_in(
  p_lat double precision default null, p_lng double precision default null,
  p_accuracy double precision default null, p_location text default 'ok'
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
  insert into public.attendance_punches (user_id, work_date, check_in_at, work_mode, location_status, distance_m, accuracy_m)
  values (auth.uid(), v_today, now(), v_mode, v_status, v_dist, round(p_accuracy))
  on conflict (user_id, work_date) do update
    set check_in_at = excluded.check_in_at, work_mode = excluded.work_mode,
        location_status = excluded.location_status, distance_m = excluded.distance_m, accuracy_m = excluded.accuracy_m
  returning * into v_row;
  return v_row;
end $$;

create or replace function public.check_out()
returns public.attendance_punches
language plpgsql security definer set search_path = public as $$
declare v_row public.attendance_punches;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  update public.attendance_punches set check_out_at = now()
   where user_id = auth.uid() and work_date = public.team_today() and check_in_at is not null
  returning * into v_row;
  if not found then raise exception 'Check in first.'; end if;
  return v_row;
end $$;

-- 3. Regularisation. -----------------------------------------------------------
create table if not exists public.attendance_regularisations (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles (id) on delete cascade,
  work_date      date not null,
  kind           text not null check (kind in ('missing_in', 'missing_out', 'wrong_mode', 'other')),
  req_in         time,
  req_out        time,
  req_mode       text check (req_mode in ('office', 'wfh')),
  reason         text not null check (length(trim(reason)) > 0),
  state          text not null default 'pending' check (state in ('pending', 'approved', 'declined', 'cancelled')),
  decided_by     uuid references public.profiles (id),
  decided_at     timestamptz,
  decision_note  text not null default '',
  created_at     timestamptz not null default now()
);
create index if not exists attendance_reg_user_idx on public.attendance_regularisations (user_id, work_date);
alter table public.attendance_regularisations enable row level security;
drop policy if exists "read own or reviewable regularisations" on public.attendance_regularisations;
create policy "read own or reviewable regularisations" on public.attendance_regularisations for select
  using (
    user_id = auth.uid()
    or public.can_review(user_id)
    or public.current_is_admin() or public.current_is_hr() or public.current_role_is('executive')
  );

-- Who decides: their manager (or backup). With no manager: HR or an admin.
-- Never your own request.
create or replace function public.can_decide_regularisation(person uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select person <> auth.uid() and (
    public.can_review(person)
    or (
      (select manager_id from public.profiles where id = person) is null
      and (public.current_is_admin() or public.current_is_hr())
    )
  );
$$;

create or replace function public.request_regularisation(
  p_date date, p_kind text, p_in time, p_out time, p_mode text, p_reason text
) returns public.attendance_regularisations
language plpgsql security definer set search_path = public as $$
declare v_row public.attendance_regularisations;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_date > public.team_today() then raise exception 'You can only regularise today or a past day.'; end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'Add a reason.'; end if;
  if p_in is not null and p_out is not null and p_out <= p_in then raise exception 'Check-out must be after check-in.'; end if;
  if exists (select 1 from public.attendance_regularisations where user_id = auth.uid() and work_date = p_date and state = 'pending') then
    raise exception 'You already have a request waiting for that day.';
  end if;
  insert into public.attendance_regularisations (user_id, work_date, kind, req_in, req_out, req_mode, reason)
  values (auth.uid(), p_date, p_kind, p_in, p_out, nullif(p_mode, ''), trim(p_reason))
  returning * into v_row;
  return v_row;
end $$;

create or replace function public.cancel_regularisation(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.attendance_regularisations set state = 'cancelled'
   where id = p_id and user_id = auth.uid() and state = 'pending';
end $$;

create or replace function public.decide_regularisation(p_id uuid, p_approve boolean, p_note text default '')
returns public.attendance_regularisations
language plpgsql security definer set search_path = public as $$
declare
  r public.attendance_regularisations;
  v_in timestamptz;
  v_out timestamptz;
begin
  select * into r from public.attendance_regularisations where id = p_id for update;
  if not found or r.state <> 'pending' then raise exception 'That request is no longer waiting.'; end if;
  if not public.can_decide_regularisation(r.user_id) then raise exception 'You can''t decide this request.'; end if;
  if not p_approve and length(trim(coalesce(p_note, ''))) = 0 then raise exception 'Add a note when you send a request back.'; end if;

  if p_approve then
    v_in  := case when r.req_in  is not null then (r.work_date + r.req_in)  at time zone 'Asia/Kolkata' end;
    v_out := case when r.req_out is not null then (r.work_date + r.req_out) at time zone 'Asia/Kolkata' end;
    insert into public.attendance_punches (user_id, work_date, check_in_at, check_out_at, work_mode, location_status, regularised)
    values (r.user_id, r.work_date, v_in, v_out, coalesce(r.req_mode, 'unknown'), 'ok', true)
    on conflict (user_id, work_date) do update
      set check_in_at  = coalesce(v_in, public.attendance_punches.check_in_at),
          check_out_at = coalesce(v_out, public.attendance_punches.check_out_at),
          work_mode    = coalesce(r.req_mode, public.attendance_punches.work_mode),
          regularised  = true;
  end if;
  update public.attendance_regularisations
     set state = case when p_approve then 'approved' else 'declined' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = coalesce(p_note, '')
   where id = p_id returning * into r;
  return r;
end $$;

-- 4. Grants. -------------------------------------------------------------------
grant select, insert, update on public.attendance_settings to authenticated;
grant select on public.attendance_punches to authenticated;
grant select on public.attendance_regularisations to authenticated;
grant execute on function public.distance_m(double precision, double precision, double precision, double precision) to authenticated;
grant execute on function public.check_in(double precision, double precision, double precision, text) to authenticated;
grant execute on function public.check_out() to authenticated;
grant execute on function public.can_decide_regularisation(uuid) to authenticated;
grant execute on function public.request_regularisation(date, text, time, time, text, text) to authenticated;
grant execute on function public.cancel_regularisation(uuid) to authenticated;
grant execute on function public.decide_regularisation(uuid, boolean, text) to authenticated;
