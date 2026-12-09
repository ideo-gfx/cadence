-- Two-step approval for daily worksheets: the reporting manager approves first,
-- then HR or an admin gives the final approval. If nobody has acted 3 days
-- after the manager approved, the day is approved automatically (nightly job).
-- Additive: a day stays 'submitted' until the final step.

alter table public.days
  add column if not exists manager_approved_at timestamptz,
  add column if not exists manager_approved_by uuid references public.profiles (id) on delete set null;

-- A day that goes back to the person and is submitted again starts over.
create or replace function public.days_reset_manager_approval()
returns trigger language plpgsql as $$
begin
  if new.state = 'submitted' and old.state in ('draft', 'returned') then
    new.manager_approved_at := null;
    new.manager_approved_by := null;
  end if;
  if new.state in ('returned', 'draft') then
    new.manager_approved_at := null;
    new.manager_approved_by := null;
  end if;
  return new;
end;
$$;
drop trigger if exists days_reset_manager_approval on public.days;
create trigger days_reset_manager_approval before update on public.days
  for each row execute function public.days_reset_manager_approval();

-- Is there an HR person or admin (other than this person) who can give the final approval?
create or replace function public.has_final_approver(p_except uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where (is_hr or is_admin) and active and id <> p_except);
$$;

-- Manager (or backup) step: passes the day to HR / admin. With nobody else to
-- give the final approval, the manager's approval is final.
create or replace function public.approve_days(p_ids uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare
  n int := 0;
  r record;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  for r in
    select id, user_id from public.days
     where id = any(p_ids) and state = 'submitted' and manager_approved_at is null and public.can_review(user_id)
  loop
    if public.has_final_approver(r.user_id) then
      update public.days
         set manager_approved_at = now(), manager_approved_by = auth.uid(),
             review_note = '', review_tasks = '[]'::jsonb, updated_at = now()
       where id = r.id;
    else
      update public.days
         set state = 'approved', manager_approved_at = now(), manager_approved_by = auth.uid(),
             reviewed_by = auth.uid(), reviewed_at = now(),
             review_note = '', review_tasks = '[]'::jsonb, updated_at = now()
       where id = r.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- People with no reporting manager go straight to HR / admin.
create or replace function public.approve_own_if_no_manager(p_id uuid)
returns public.days language plpgsql security definer set search_path = public as $$
declare
  v_day public.days;
begin
  if (select manager_id from public.profiles where id = auth.uid()) is null then
    if public.has_final_approver(auth.uid()) then
      update public.days
         set manager_approved_at = now(), updated_at = now()
       where id = p_id and user_id = auth.uid() and state = 'submitted'
      returning * into v_day;
    else
      update public.days
         set state = 'approved', reviewed_by = null, reviewed_at = now(), review_note = '', updated_at = now()
       where id = p_id and user_id = auth.uid() and state = 'submitted'
      returning * into v_day;
    end if;
  end if;
  if v_day.id is null then
    select * into v_day from public.days where id = p_id and user_id = auth.uid();
  end if;
  return v_day;
end;
$$;

-- Final step: HR or an admin approves days the manager has approved (not their own).
create or replace function public.hr_approve_days(p_ids uuid[])
returns int language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  perform public.require_hr();
  update public.days
     set state = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
   where id = any(p_ids) and state = 'submitted' and manager_approved_at is not null and user_id <> auth.uid();
  get diagnostics n = row_count;
  return n;
end;
$$;

-- HR or an admin sends a day back to the person, with a reason.
create or replace function public.hr_return_day(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.require_hr();
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'Say why you''re sending it back.'; end if;
  update public.days
     set state = 'returned', reviewed_by = auth.uid(), reviewed_at = now(),
         review_note = trim(p_reason), review_tasks = '[]'::jsonb, updated_at = now()
   where id = p_id and state = 'submitted' and manager_approved_at is not null and user_id <> auth.uid();
  if not found then raise exception 'That day isn''t waiting for you any more.'; end if;
  delete from public.project_reviews where day_id = p_id;
end;
$$;

-- The days waiting for the final approval: who, when, hours. No task text.
create or replace function public.hr_day_queue()
returns table (id uuid, user_id uuid, work_date date, status public.day_status, hours numeric, manager_approved_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_hr();
  return query
    select d.id, d.user_id, d.work_date, d.status,
           coalesce((select sum(t.hours) from public.tasks t where t.day_id = d.id), 0),
           d.manager_approved_at
      from public.days d
     where d.state = 'submitted' and d.manager_approved_at is not null
     order by d.work_date, d.user_id;
end;
$$;

-- Nightly: approve days nobody finished within p_days of the manager's approval.
create or replace function public.auto_approve_days(p_days int default 3)
returns int language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  update public.days
     set state = 'approved', reviewed_by = null, reviewed_at = now(), updated_at = now()
   where state = 'submitted' and manager_approved_at is not null
     and manager_approved_at <= now() - make_interval(days => p_days);
  get diagnostics n = row_count;
  return n;
end;
$$;

grant execute on function public.has_final_approver(uuid) to authenticated, service_role;
grant execute on function public.approve_days(uuid[]) to authenticated, service_role;
grant execute on function public.approve_own_if_no_manager(uuid) to authenticated, service_role;
grant execute on function public.hr_approve_days(uuid[]) to authenticated, service_role;
grant execute on function public.hr_return_day(uuid, text) to authenticated, service_role;
grant execute on function public.hr_day_queue() to authenticated, service_role;
revoke execute on function public.auto_approve_days(int) from public, anon, authenticated;
grant execute on function public.auto_approve_days(int) to service_role;
notify pgrst, 'reload schema';
