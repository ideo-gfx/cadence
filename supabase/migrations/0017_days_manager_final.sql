-- Daily worksheets need only the reporting manager's approval. HR's second
-- approval stays for leave only (0012). Replaces the day half of 0014:
--  * the manager's (or backup's) approval is final;
--  * people with no manager are approved straight away, as before 0014;
--  * days already waiting for HR are approved now.
-- The unused hr_* day functions from 0014 are left in place, harmlessly.
-- Safe to run more than once. Grants are unchanged (same function signatures).

create or replace function public.approve_days(p_ids uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare
  n int := 0;
  r record;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  for r in
    select id, user_id from public.days
     where id = any(p_ids) and state = 'submitted' and public.can_review(user_id)
  loop
    update public.days
       set state = 'approved', manager_approved_at = now(), manager_approved_by = auth.uid(),
           reviewed_by = auth.uid(), reviewed_at = now(),
           review_note = '', review_tasks = '[]'::jsonb, updated_at = now()
     where id = r.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function public.approve_own_if_no_manager(p_id uuid)
returns public.days language plpgsql security definer set search_path = public as $$
declare
  v_day public.days;
begin
  if (select manager_id from public.profiles where id = auth.uid()) is null then
    update public.days
       set state = 'approved', reviewed_by = null, reviewed_at = now(), review_note = '', updated_at = now()
     where id = p_id and user_id = auth.uid() and state = 'submitted'
    returning * into v_day;
  end if;
  if v_day.id is null then
    select * into v_day from public.days where id = p_id and user_id = auth.uid();
  end if;
  return v_day;
end;
$$;

-- Days the manager already approved that were waiting for HR: approve them now.
update public.days
   set state = 'approved', reviewed_by = manager_approved_by, reviewed_at = now(), updated_at = now()
 where state = 'submitted' and manager_approved_at is not null;

grant execute on function public.approve_days(uuid[]) to authenticated, service_role;
grant execute on function public.approve_own_if_no_manager(uuid) to authenticated, service_role;
notify pgrst, 'reload schema';
