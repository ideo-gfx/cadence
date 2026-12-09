-- Role hierarchy: Admin > Leadership > HR > Manager > Employee > Intern.
-- Adds the Intern type (a flag, like HR; an intern works as an employee) and
-- makes HR's edits follow the ranking: you can edit people below you, never
-- your own rank or above. Admins can edit everyone. Additive.

alter table public.profiles
  add column if not exists is_intern boolean not null default false;

-- 5 admin, 4 leadership, 3 HR, 2 manager, 1 employee, 0 intern.
create or replace function public.profile_rank(p public.profiles)
returns int language sql immutable as $$
  select case
    when p.is_admin then 5
    when p.role = 'executive' then 4
    when p.is_hr then 3
    when p.role = 'manager' then 2
    when p.is_intern then 0
    else 1
  end;
$$;

create or replace function public.current_rank()
returns int language sql stable security definer set search_path = public as $$
  select coalesce((select public.profile_rank(p) from public.profiles p where p.id = auth.uid() and p.active), -1);
$$;

create or replace function public.can_edit_person(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_is_admin()
      or (select public.current_rank() > public.profile_rank(t) from public.profiles t where t.id = p_id);
$$;

-- HR's edit of employee details now checks the ranking (see 0011 for the rest).
create or replace function public.hr_update_person(
  p_id uuid, p_code text, p_designation text, p_joined date, p_last_day date
) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_old public.profiles;
  v_cancelled int := 0;
begin
  perform public.require_hr();
  select * into v_old from public.profiles where id = p_id;
  if v_old.id is null then raise exception 'That person wasn''t found.'; end if;
  if not public.can_edit_person(p_id) then
    raise exception 'You can only edit people below your own role. Ask an admin.';
  end if;
  if p_last_day is not null and p_joined is not null and p_last_day < p_joined then
    raise exception 'The last working day can''t be before the joining date.';
  end if;
  if p_last_day is not null and p_id = auth.uid() then
    raise exception 'Ask another HR person or an admin to set your own last working day.';
  end if;

  update public.profiles
     set employee_code = trim(coalesce(p_code, '')),
         designation = trim(coalesce(p_designation, '')),
         joined_on = p_joined,
         last_working_day = p_last_day
   where id = p_id;

  if p_last_day is not null then
    with gone as (
      update public.leave_requests
         set state = 'cancelled', review_note = 'Cancelled: after last working day',
             reviewed_by = auth.uid(), reviewed_at = now()
       where user_id = p_id and state in ('pending', 'approved') and starts_on > p_last_day
      returning id
    ), cleared as (
      delete from public.days d using gone
       where d.leave_request_id = gone.id
         and not exists (select 1 from public.tasks t where t.day_id = d.id)
    )
    select count(*) into v_cancelled from gone;
  end if;

  perform public.hr_log(p_id, 'person_updated', jsonb_build_object(
    'employee_code', trim(coalesce(p_code, '')), 'designation', trim(coalesce(p_designation, '')),
    'joined_on', p_joined, 'last_working_day', p_last_day,
    'previous_last_working_day', v_old.last_working_day, 'leave_cancelled', v_cancelled));
  return v_cancelled;
end;
$$;

grant execute on function public.profile_rank(public.profiles) to authenticated, service_role;
grant execute on function public.current_rank() to authenticated, service_role;
grant execute on function public.can_edit_person(uuid) to authenticated, service_role;
grant execute on function public.hr_update_person(uuid, text, text, date, date) to authenticated, service_role;
grant select, update on public.profiles to authenticated;
notify pgrst, 'reload schema';
