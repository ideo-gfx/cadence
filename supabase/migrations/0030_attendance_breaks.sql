-- Breaks. A person on a check-in can start a break (lunch, tea or short, personal)
-- and resume. Break time is not counted as worked time.
--  * attendance_breaks: one row per break, for the history.
--  * attendance_punches gains break_minutes (finished breaks) and on_break_since
--    (the open break), so worked time = out/now - in - breaks.
-- Replaces check_out (0027) so checking out while on a break ends the break first.
-- Needs 0020-0029 first. Safe to run more than once. Grants are at the end.

alter table public.attendance_punches add column if not exists break_minutes int not null default 0;
alter table public.attendance_punches add column if not exists on_break_since timestamptz;
alter table public.attendance_punches add column if not exists break_kind text;

create table if not exists public.attendance_breaks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  work_date   date not null,
  kind        text not null check (kind in ('lunch', 'short', 'personal')),
  started_at  timestamptz not null default now(),
  ended_at    timestamptz
);
create index if not exists attendance_breaks_user_idx on public.attendance_breaks (user_id, work_date);
alter table public.attendance_breaks enable row level security;
drop policy if exists "read own team or all breaks" on public.attendance_breaks;
create policy "read own team or all breaks" on public.attendance_breaks for select
  using (
    user_id = auth.uid()
    or public.current_is_admin() or public.current_is_hr() or public.current_role_is('executive')
    or exists (select 1 from public.profiles p where p.id = user_id and p.manager_id = auth.uid())
    or public.can_review(user_id)
  );
-- No insert/update/delete policies: changes go through the functions below.

create or replace function public.start_break(p_kind text)
returns public.attendance_punches
language plpgsql security definer set search_path = public as $$
declare v_row public.attendance_punches; v_today date := public.team_today();
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_kind not in ('lunch', 'short', 'personal') then raise exception 'Pick a break type.'; end if;
  select * into v_row from public.attendance_punches where user_id = auth.uid() and work_date = v_today for update;
  if not found or v_row.check_in_at is null then raise exception 'Check in first.'; end if;
  if v_row.check_out_at is not null then raise exception 'You have already checked out today.'; end if;
  if v_row.on_break_since is not null then raise exception 'You are already on a break.'; end if;
  insert into public.attendance_breaks (user_id, work_date, kind) values (auth.uid(), v_today, p_kind);
  update public.attendance_punches set on_break_since = now(), break_kind = p_kind where id = v_row.id returning * into v_row;
  return v_row;
end $$;

-- Closes the open break (if any) and adds its minutes to the day.
create or replace function public.close_break(p_user uuid, p_date date)
returns void language plpgsql security definer set search_path = public as $$
declare v_since timestamptz;
begin
  select on_break_since into v_since from public.attendance_punches where user_id = p_user and work_date = p_date;
  if v_since is null then return; end if;
  update public.attendance_breaks set ended_at = now()
   where user_id = p_user and work_date = p_date and ended_at is null;
  update public.attendance_punches
     set break_minutes = break_minutes + greatest(0, round(extract(epoch from (now() - v_since)) / 60))::int,
         on_break_since = null, break_kind = null
   where user_id = p_user and work_date = p_date;
end $$;

create or replace function public.end_break()
returns public.attendance_punches
language plpgsql security definer set search_path = public as $$
declare v_row public.attendance_punches; v_today date := public.team_today();
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not exists (select 1 from public.attendance_punches where user_id = auth.uid() and work_date = v_today and on_break_since is not null) then
    raise exception 'You are not on a break.';
  end if;
  perform public.close_break(auth.uid(), v_today);
  select * into v_row from public.attendance_punches where user_id = auth.uid() and work_date = v_today;
  return v_row;
end $$;

create or replace function public.check_out()
returns public.attendance_punches
language plpgsql security definer set search_path = public as $$
declare v_row public.attendance_punches;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if public.on_full_day_leave(auth.uid(), public.team_today()) then
    raise exception 'You are on approved leave today, so check-out is switched off.';
  end if;
  perform public.close_break(auth.uid(), public.team_today());
  update public.attendance_punches set check_out_at = now()
   where user_id = auth.uid() and work_date = public.team_today() and check_in_at is not null
  returning * into v_row;
  if not found then raise exception 'Check in first.'; end if;
  return v_row;
end $$;

-- 7 PM office hours were set in 0026; nothing to change here.

grant select on public.attendance_breaks to authenticated;
grant execute on function public.start_break(text) to authenticated;
grant execute on function public.end_break() to authenticated;
grant execute on function public.check_out() to authenticated;
-- close_break is only called by the functions above.
revoke execute on function public.close_break(uuid, date) from public, anon, authenticated;
