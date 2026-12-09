-- Project allocation for the HR dashboard: hours logged per person per project
-- in a date range. Hours and project names only, never task text. Counts days
-- that are submitted or approved.
create or replace function public.hr_project_hours(p_from date, p_to date)
returns table (user_id uuid, project_id uuid, project text, hours numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_hr();
  return query
    select d.user_id,
           t.project_id,
           coalesce(p.name, nullif(trim(t.project_other), ''), 'Other')::text,
           sum(t.hours)::numeric
      from public.tasks t
      join public.days d on d.id = t.day_id
      left join public.projects p on p.id = t.project_id
     where d.work_date between p_from and p_to
       and d.state in ('submitted', 'approved')
     group by d.user_id, t.project_id, 3;
end;
$$;
revoke execute on function public.hr_project_hours(date, date) from public, anon;
grant execute on function public.hr_project_hours(date, date) to authenticated, service_role;
