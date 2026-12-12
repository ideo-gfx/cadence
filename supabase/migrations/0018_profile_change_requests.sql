-- Self-service profile changes with admin approval.
-- People ask to change their name, employee ID or designation from Settings;
-- an admin approves or declines. An employee ID can be changed at most 3 times
-- per person through this flow (setting it the first time, from blank, is free;
-- admins editing directly on People are not limited). Admins' own requests apply at once.
-- Safe to run more than once. Includes grants to authenticated.

create table if not exists public.profile_change_requests (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  full_name     text,            -- null = no change asked
  employee_code text,
  designation   text,
  state         text not null default 'pending' check (state in ('pending', 'approved', 'declined', 'cancelled')),
  code_counts   boolean not null default false,  -- this request changes an existing employee ID
  review_note   text not null default '',
  reviewed_by   uuid references public.profiles (id) on delete set null,
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists profile_change_requests_user_idx on public.profile_change_requests (user_id, created_at desc);
create unique index if not exists profile_change_requests_one_pending
  on public.profile_change_requests (user_id) where state = 'pending';

alter table public.profile_change_requests enable row level security;
drop policy if exists "read own or admin" on public.profile_change_requests;
create policy "read own or admin"
  on public.profile_change_requests for select
  using (user_id = auth.uid() or public.current_is_admin());
-- No direct writes: everything goes through the functions below.

-- How many times this person's employee ID has been changed through requests.
create or replace function public.employee_id_changes_used(p_user uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.profile_change_requests
   where user_id = p_user and state = 'approved' and code_counts;
$$;

create or replace function public.request_profile_change(p_name text, p_code text, p_designation text)
returns public.profile_change_requests
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles;
  r public.profile_change_requests;
  v_name text := trim(coalesce(p_name, ''));
  v_code text := trim(coalesce(p_code, ''));
  v_desig text := trim(coalesce(p_designation, ''));
  n_name text; n_code text; n_desig text;
  v_counts boolean := false;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into me from public.profiles where id = auth.uid() and active;
  if me.id is null then raise exception 'Your account isn''t active.'; end if;

  n_name := case when v_name <> '' and v_name <> me.full_name then v_name end;
  n_code := case when v_code <> coalesce(me.employee_code, '') then v_code end;
  n_desig := case when v_desig <> coalesce(me.designation, '') then v_desig end;
  if n_name is null and n_code is null and n_desig is null then
    raise exception 'Nothing to change.';
  end if;

  if n_code is not null and n_code <> '' and exists (
       select 1 from public.profiles where lower(employee_code) = lower(n_code) and id <> me.id) then
    raise exception 'Another person already has employee ID %.', n_code;
  end if;
  v_counts := n_code is not null and coalesce(me.employee_code, '') <> '';
  if v_counts and not me.is_admin
     and public.employee_id_changes_used(me.id) >= 3 then
    raise exception 'You''ve used all 3 employee ID changes. Ask an admin to change it.';
  end if;

  -- Admins have nobody above them: their change applies now.
  if me.is_admin then
    update public.profiles
       set full_name = coalesce(n_name, full_name),
           employee_code = coalesce(n_code, employee_code),
           designation = coalesce(n_desig, designation)
     where id = me.id;
    insert into public.profile_change_requests
      (user_id, full_name, employee_code, designation, state, code_counts, reviewed_by, reviewed_at)
    values (me.id, n_name, n_code, n_desig, 'approved', false, me.id, now())
    returning * into r;
    return r;
  end if;

  if exists (select 1 from public.profile_change_requests where user_id = me.id and state = 'pending') then
    raise exception 'You already have a change waiting for an admin. Cancel it first to send a new one.';
  end if;

  insert into public.profile_change_requests (user_id, full_name, employee_code, designation, code_counts)
  values (me.id, n_name, n_code, n_desig, v_counts)
  returning * into r;
  return r;
end;
$$;

create or replace function public.cancel_profile_change(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.profile_change_requests set state = 'cancelled'
   where id = p_id and user_id = auth.uid() and state = 'pending';
  if not found then raise exception 'That request isn''t waiting any more.'; end if;
end;
$$;

create or replace function public.review_profile_change(p_id uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.profile_change_requests;
  p public.profiles;
begin
  if auth.uid() is null or not public.current_is_admin() then
    raise exception 'Only admins can review profile changes.';
  end if;
  select * into r from public.profile_change_requests where id = p_id and state = 'pending' for update;
  if r.id is null then raise exception 'That request isn''t waiting any more.'; end if;
  if r.user_id = auth.uid() then raise exception 'You can''t review your own request.'; end if;
  if not p_approve and length(trim(coalesce(p_note, ''))) = 0 then
    raise exception 'Say why you''re declining it.';
  end if;

  if p_approve then
    if r.employee_code is not null and r.employee_code <> '' and exists (
         select 1 from public.profiles where lower(employee_code) = lower(r.employee_code) and id <> r.user_id) then
      raise exception 'Another person already has employee ID %.', r.employee_code;
    end if;
    select * into p from public.profiles where id = r.user_id;
    update public.profiles
       set full_name = coalesce(r.full_name, full_name),
           employee_code = coalesce(r.employee_code, employee_code),
           designation = coalesce(r.designation, designation)
     where id = r.user_id;
    perform public.hr_log(r.user_id, 'profile_change_approved', jsonb_build_object(
      'full_name', jsonb_build_array(p.full_name, r.full_name),
      'employee_code', jsonb_build_array(p.employee_code, r.employee_code),
      'designation', jsonb_build_array(p.designation, r.designation)));
  end if;

  update public.profile_change_requests
     set state = case when p_approve then 'approved' else 'declined' end,
         review_note = trim(coalesce(p_note, '')), reviewed_by = auth.uid(), reviewed_at = now()
   where id = r.id;
end;
$$;

grant select on public.profile_change_requests to authenticated;
grant all on public.profile_change_requests to service_role;
grant execute on function public.employee_id_changes_used(uuid) to authenticated, service_role;
grant execute on function public.request_profile_change(text, text, text) to authenticated, service_role;
grant execute on function public.cancel_profile_change(uuid) to authenticated, service_role;
grant execute on function public.review_profile_change(uuid, boolean, text) to authenticated, service_role;
notify pgrst, 'reload schema';
