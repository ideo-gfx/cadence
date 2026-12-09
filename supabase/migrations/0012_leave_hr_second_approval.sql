-- Two-step leave approval: the reporting manager approves first, then HR gives
-- the final approval. If HR hasn't acted 3 days after the manager approved,
-- the request is approved automatically (nightly job). Additive: a request
-- stays 'pending' until HR (or the auto-approval) finishes it.

alter table public.leave_requests
  add column if not exists manager_approved_at timestamptz,
  add column if not exists manager_approved_by uuid references public.profiles (id) on delete set null;

-- Requests already waiting stay with the manager (manager_approved_at null).

-- Manager (or backup) step. Declining ends it; approving passes it to HR.
-- With no HR person set up, or if the manager is the final say, approval is final.
create or replace function public.review_leave(p_id uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_has_hr boolean;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not p_approve and length(trim(coalesce(p_note, ''))) = 0 then
    raise exception 'Say why you''re declining it.';
  end if;
  select exists (select 1 from public.profiles where is_hr and active) into v_has_hr;

  if not p_approve then
    update public.leave_requests
       set state = 'declined', reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(p_note)
     where id = p_id and state = 'pending' and manager_approved_at is null and public.can_review(user_id);
  elsif v_has_hr then
    update public.leave_requests
       set manager_approved_at = now(), manager_approved_by = auth.uid(), review_note = trim(coalesce(p_note, ''))
     where id = p_id and state = 'pending' and manager_approved_at is null and public.can_review(user_id);
  else
    update public.leave_requests
       set state = 'approved', manager_approved_at = now(), manager_approved_by = auth.uid(),
           reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(coalesce(p_note, ''))
     where id = p_id and state = 'pending' and manager_approved_at is null and public.can_review(user_id);
  end if;
  if not found then raise exception 'That request isn''t waiting for you any more.'; end if;
  if p_approve and not v_has_hr then perform public.apply_leave(p_id); end if;
end;
$$;

-- Someone with no reporting manager skips the manager step and goes to HR.
create or replace function public.leave_skip_manager()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.state = 'pending' and new.manager_approved_at is null
     and (select manager_id from public.profiles where id = new.user_id) is null then
    new.manager_approved_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists leave_skip_manager on public.leave_requests;
create trigger leave_skip_manager before insert on public.leave_requests
  for each row execute function public.leave_skip_manager();

-- Booking leave: see 0011, with the no-manager case sent to HR.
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

-- HR's final step: approve or decline, once the manager has approved (HR may
-- also step in earlier). Nobody decides their own leave.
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
   where id = p_id and state = 'pending' and user_id <> auth.uid()
  returning user_id into v_user;
  if v_user is null then raise exception 'That request isn''t waiting for you any more.'; end if;
  if p_approve then perform public.apply_leave(p_id); end if;
  perform public.hr_log(v_user, case when p_approve then 'leave_approved' else 'leave_declined' end,
    jsonb_build_object('request', p_id, 'note', trim(p_note)));
end;
$$;

-- Nightly: approve what HR left alone for 3 days after the manager approved.
create or replace function public.auto_approve_leave(p_days int default 3)
returns int language plpgsql security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select id, user_id from public.leave_requests
     where state = 'pending' and manager_approved_at is not null
       and manager_approved_at <= now() - make_interval(days => p_days)
  loop
    update public.leave_requests
       set state = 'approved', reviewed_at = now(), reviewed_by = null,
           review_note = 'Approved automatically: HR did not respond within ' || p_days || ' days.'
     where id = r.id;
    perform public.apply_leave(r.id);
    insert into public.hr_audit (actor_id, person_id, action, detail)
    values (null, r.user_id, 'leave_auto_approved', jsonb_build_object('request', r.id, 'after_days', p_days));
    n := n + 1;
  end loop;
  return n;
end;
$$;

grant execute on function public.review_leave(uuid, boolean, text) to authenticated, service_role;
grant execute on function public.hr_decide_leave(uuid, boolean, text) to authenticated, service_role;
revoke execute on function public.auto_approve_leave(int) from public, anon, authenticated;
grant execute on function public.auto_approve_leave(int) to service_role;
grant select on public.leave_requests to authenticated;
