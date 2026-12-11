-- Fill in a timesheet up to 30 days back (was 7), so people can catch up on
-- older days with a date picker. Everything else about entry is unchanged.
-- Safe to run more than once. Grants are unchanged (nothing new is created).

-- Creating a day: allow up to 30 days back.
drop policy if exists "create own day in window" on public.days;
create policy "create own day in window"
  on public.days for insert
  with check (
    user_id = auth.uid()
    and work_date between public.team_today() - 30 and public.team_today()
    and state in ('draft', 'submitted')
  );

-- save_day as in 0004, with the 30-day window.
create or replace function public.save_day(
  p_date date,
  p_status public.day_status,
  p_note text,
  p_tasks jsonb,
  p_submit boolean
) returns public.days
language plpgsql security invoker set search_path = public as $$
declare
  v_day public.days;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.';
  end if;
  if p_date > public.team_today() then
    raise exception 'You can''t log a day in the future.';
  end if;

  select * into v_day from public.days where user_id = auth.uid() and work_date = p_date;
  if v_day.id is not null and v_day.state not in ('draft', 'returned') then
    raise exception 'This day is already submitted. Ask your manager to send it back to change it.';
  end if;
  if (v_day.id is null or v_day.state = 'draft') and p_date < public.team_today() - 30 then
    raise exception 'You can only log the last 30 days.';
  end if;

  if v_day.id is null then
    insert into public.days (user_id, work_date, status, note)
    values (auth.uid(), p_date, p_status, coalesce(p_note, ''))
    returning * into v_day;
  else
    update public.days
       set status = p_status, note = coalesce(p_note, ''), updated_at = now()
     where id = v_day.id
    returning * into v_day;
  end if;

  delete from public.tasks where day_id = v_day.id;
  insert into public.tasks (day_id, position, description, project_id, project_other, hours, status, blocker)
  select v_day.id,
         t.ord - 1,
         trim(t.elem ->> 'description'),
         nullif(t.elem ->> 'project_id', '')::uuid,
         trim(coalesce(t.elem ->> 'project_other', '')),
         (t.elem ->> 'hours')::numeric,
         (t.elem ->> 'status')::public.task_status,
         trim(coalesce(t.elem ->> 'blocker', ''))
    from jsonb_array_elements(coalesce(p_tasks, '[]'::jsonb)) with ordinality as t(elem, ord);

  if p_submit then
    if p_status not in ('full_day_leave', 'holiday')
       and not exists (select 1 from public.tasks where day_id = v_day.id) then
      raise exception 'Add at least one task before submitting.';
    end if;
    update public.days
       set state = 'submitted', submitted_at = now(), updated_at = now()
     where id = v_day.id
    returning * into v_day;
    v_day := public.approve_own_if_no_manager(v_day.id);
  end if;

  return v_day;
end;
$$;

grant execute on function public.save_day(date, public.day_status, text, jsonb, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
