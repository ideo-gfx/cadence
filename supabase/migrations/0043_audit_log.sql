-- Audit log (IP-21). Needs 0001-0038 first (it does not depend on 0039-0042). Safe to run more than once.
-- Who changed what, and when. Entries are written by database triggers, so no screen can skip them.
-- The table is insert-only: nobody (admins included) can edit or delete an entry. Entries older than 2 years may be purged.
-- Pay, bank details, reasons and other free text are NEVER stored: only "these fields changed".
-- Read access: admins, leadership and akshay.p@ideogfx.com see everything; HR sees people, leave and document entries.

create table if not exists public.audit_log (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  actor_id     uuid,            -- plain uuid, no foreign key: history must survive deleted people
  actor_name   text not null default 'System',
  category     text not null,   -- people, leave, timesheets, attendance, projects, settings, payroll, documents, tickets, pip
  action       text not null,   -- e.g. person_updated, leave_approved
  record_type  text not null,
  record_id    text,
  subject_id   uuid,            -- the person it was done to, when there is one
  subject_name text,
  label        text not null default '',
  changes      jsonb not null default '[]'   -- [{field, from, to}] or [{field, hidden: true}]
);
create index if not exists audit_log_time_idx on public.audit_log (created_at desc);
create index if not exists audit_log_cat_idx on public.audit_log (category, created_at desc);
create index if not exists audit_log_actor_idx on public.audit_log (actor_id, created_at desc);
create index if not exists audit_log_subject_idx on public.audit_log (subject_id, created_at desc);

alter table public.audit_log enable row level security;

drop policy if exists "audit log readers" on public.audit_log;
create policy "audit log readers" on public.audit_log for select to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.is_admin or p.role = 'executive' or lower(p.email) = 'akshay.p@ideogfx.com'
           or (p.is_hr and public.audit_log.category in ('people', 'leave', 'documents')))
  ));

-- Insert-only. A row can be removed only once it is older than 2 years. TRUNCATE is blocked.
create or replace function public.audit_log_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and old.created_at < now() - interval '2 years' then
    return old;
  end if;
  raise exception 'The audit log cannot be changed';
end $$;
drop trigger if exists audit_log_no_change on public.audit_log;
create trigger audit_log_no_change before update or delete on public.audit_log
  for each row execute function public.audit_log_guard();
drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function public.audit_log_guard();

-- The only writer. Not callable from the app, only from the trigger functions below.
create or replace function public.audit_write(
  p_category text, p_action text, p_record_type text, p_record_id text,
  p_subject uuid, p_label text, p_changes jsonb, p_subject_fallback text default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  a uuid := auth.uid();
  an text;
  sn text;
begin
  if a is not null then select full_name into an from public.profiles where id = a; end if;
  if p_subject is not null then select full_name into sn from public.profiles where id = p_subject; end if;
  insert into public.audit_log (actor_id, actor_name, category, action, record_type, record_id, subject_id, subject_name, label, changes)
  values (a, coalesce(nullif(an, ''), case when a is null then 'System' else 'Unknown' end), p_category, p_action, p_record_type,
          p_record_id, p_subject, coalesce(sn, p_subject_fallback), coalesce(p_label, ''), coalesce(p_changes, '[]'));
end $$;
revoke all on function public.audit_write(text, text, text, text, uuid, text, jsonb, text) from public, anon, authenticated;

-- A short, safe description of the record (never free text or money).
create or replace function public.audit_label(rt text, r jsonb) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  return case rt
    when 'person'          then coalesce(r->>'full_name', '')
    when 'leave'           then (r->>'starts_on') || case when r->>'ends_on' <> r->>'starts_on' then ' to ' || (r->>'ends_on') else '' end
    when 'leave_balance'   then (r->>'kind') || ' ' || (r->>'leave_type') || ' ' || (r->>'leave_year')
    when 'timesheet'       then (r->>'work_date')
    when 'regularisation'  then (r->>'work_date')
    when 'project'         then coalesce(r->>'name', '')
    when 'project_billing' then coalesce((select name from public.projects where id = (r->>'project_id')::uuid), '')
    when 'client'          then coalesce(r->>'name', '')
    when 'holiday'         then coalesce(r->>'name', '') || ' · ' || coalesce(r->>'holiday_date', '')
    when 'document'        then coalesce(r->>'title', '')
    when 'document_view'   then coalesce(r->>'label', '')
    when 'payslip'         then coalesce(r->>'month', '')
    when 'ticket'          then '#' || coalesce(r->>'number', '')
    when 'pip'             then '#' || coalesce(r->>'number', '')
    else '' end;
exception when others then
  return '';
end $$;
revoke all on function public.audit_label(text, jsonb) from public, anon, authenticated;

-- Turns an id field into a readable name.
create or replace function public.audit_name_of(f text, v jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare nm text;
begin
  if v is null or jsonb_typeof(v) = 'null' then return v; end if;
  if f in ('manager_id', 'lead_id', 'assignee_id', 'leadership_id', 'delegate_id') then
    select full_name into nm from public.profiles where id = (v #>> '{}')::uuid;
  elsif f = 'client_id' then
    select name into nm from public.clients where id = (v #>> '{}')::uuid;
  else
    return v;
  end if;
  return to_jsonb(coalesce(nm, 'Unknown'));
exception when others then
  return v;
end $$;
revoke all on function public.audit_name_of(text, jsonb) from public, anon, authenticated;

-- One trigger function for every watched table. Arguments, in order:
--   category, record_type, subject column ('' for none), state column ('' for none),
--   visible fields (csv, values stored), hidden fields (csv, only the field name stored),
--   action to use for an INSERT ('' for the default).
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cat text := tg_argv[0];
  rt text := tg_argv[1];
  subj_col text := tg_argv[2];
  state_col text := tg_argv[3];
  visible text := tg_argv[4];
  hidden text := tg_argv[5];
  ins_action text := tg_argv[6];
  o jsonb;
  n jsonb;
  r jsonb;
  ch jsonb := '[]';
  f text;
  act text;
  subj uuid;
begin
  if tg_op = 'DELETE' then r := to_jsonb(old); else r := to_jsonb(new); end if;

  if tg_op = 'UPDATE' then
    o := to_jsonb(old);
    n := to_jsonb(new);
    foreach f in array string_to_array(visible, ',') loop
      if f <> '' and (o -> f) is distinct from (n -> f) then
        ch := ch || jsonb_build_array(jsonb_build_object('field', f, 'from', public.audit_name_of(f, o -> f), 'to', public.audit_name_of(f, n -> f)));
      end if;
    end loop;
    foreach f in array string_to_array(hidden, ',') loop
      if f <> '' and (o -> f) is distinct from (n -> f) then
        ch := ch || jsonb_build_array(jsonb_build_object('field', f, 'hidden', true));
      end if;
    end loop;
    if jsonb_array_length(ch) = 0 then return null; end if;
  end if;

  if subj_col <> '' and (r ->> subj_col) is not null then subj := (r ->> subj_col)::uuid; end if;

  if tg_op = 'INSERT' then
    act := coalesce(nullif(ins_action, ''), rt || '_created');
    if state_col <> '' and ins_action = '' and (r ->> state_col) is not null and (r ->> state_col) not in ('pending', 'draft', 'open') then
      act := rt || '_' || (r ->> state_col);
    end if;
  elsif tg_op = 'DELETE' then
    act := rt || '_deleted';
  elsif state_col <> '' and (o -> state_col) is distinct from (n -> state_col) then
    act := rt || '_' || (n ->> state_col);
  else
    act := rt || '_updated';
  end if;

  perform public.audit_write(cat, act, rt, r ->> coalesce(nullif(tg_argv[7], ''), 'id'), subj, public.audit_label(rt, r), ch,
                             case when rt = 'person' then r ->> 'full_name' end);
  return null;
end $$;
revoke all on function public.audit_row() from public, anon, authenticated;

-- ---- the watched tables ----
-- args: category, record_type, subject col, state col, visible, hidden, insert action, record id col

-- People and access. Names, codes and designations: only "changed", never the values.
drop trigger if exists audit_profiles on public.profiles;
create trigger audit_profiles after insert or update or delete on public.profiles
  for each row execute function public.audit_row('people', 'person', 'id', '',
    'role,is_admin,is_hr,is_intern,active,manager_id,can_manage_projects',
    'full_name,employee_code,designation,joined_on,last_working_day', '', 'id');

drop trigger if exists audit_profile_changes on public.profile_change_requests;
create trigger audit_profile_changes after insert or update on public.profile_change_requests
  for each row execute function public.audit_row('people', 'profile_change', 'user_id', 'state', 'state',
    'full_name,employee_code,designation', '', 'id');

drop trigger if exists audit_delegates on public.approval_delegates;
create trigger audit_delegates after insert or update or delete on public.approval_delegates
  for each row execute function public.audit_row('people', 'delegate', 'manager_id', '', 'delegate_id,starts_on,ends_on', '', '', 'manager_id');

-- Leave
drop trigger if exists audit_leave on public.leave_requests;
create trigger audit_leave after insert or update on public.leave_requests
  for each row execute function public.audit_row('leave', 'leave', 'user_id', 'state', 'state,starts_on,ends_on,days,leave_type', 'reason', '', 'id');

drop trigger if exists audit_leave_balance on public.leave_adjustments;
create trigger audit_leave_balance after insert on public.leave_adjustments
  for each row execute function public.audit_row('leave', 'leave_balance', 'user_id', '', '', 'reason', 'leave_balance_adjusted', 'id');

-- Timesheets: only a manager's decision (approved or sent back), not the daily submit.
drop trigger if exists audit_days on public.days;
create trigger audit_days after update on public.days
  for each row when (old.state is distinct from new.state and new.state in ('approved', 'returned'))
  execute function public.audit_row('timesheets', 'timesheet', 'user_id', 'state', 'state', 'review_note', '', 'id');

drop trigger if exists audit_regularisation on public.attendance_regularisations;
create trigger audit_regularisation after update on public.attendance_regularisations
  for each row when (old.state is distinct from new.state and new.state <> 'pending')
  execute function public.audit_row('attendance', 'regularisation', 'user_id', 'state', 'state,kind', 'reason,decision_note', '', 'id');

-- Projects, clients and billing setup. Budget amount and rate: field name only.
drop trigger if exists audit_projects on public.projects;
create trigger audit_projects after insert or update on public.projects
  for each row execute function public.audit_row('projects', 'project', '', '', 'name,active,lead_id', '', '', 'id');

drop trigger if exists audit_clients on public.clients;
create trigger audit_clients after insert or update on public.clients
  for each row execute function public.audit_row('projects', 'client', '', '', 'name,active', '', '', 'id');

drop trigger if exists audit_billing on public.project_billing;
create trigger audit_billing after insert or update on public.project_billing
  for each row execute function public.audit_row('projects', 'project_billing', '', '', 'client_id,billing_type,budget_hours,starts_on,ends_on', 'budget_amount,rate', '', 'project_id');

-- Company settings
drop trigger if exists audit_holidays on public.holidays;
create trigger audit_holidays after insert or update or delete on public.holidays
  for each row execute function public.audit_row('settings', 'holiday', '', '', 'holiday_date,name', '', '', 'holiday_date');

drop trigger if exists audit_attendance_settings on public.attendance_settings;
create trigger audit_attendance_settings after update on public.attendance_settings
  for each row execute function public.audit_row('settings', 'attendance_settings', '', '', 'office_name,shift_start,shift_end,grace_min,radius_m', 'office_lat,office_lng', '', 'id');

-- Payroll: who touched whose pay, never the amounts or bank details.
drop trigger if exists audit_pay_items on public.pay_items;
create trigger audit_pay_items after insert or update or delete on public.pay_items
  for each row execute function public.audit_row('payroll', 'pay_item', 'user_id', '', '', 'kind,name,annual_amount', '', 'id');

drop trigger if exists audit_bank on public.bank_details;
create trigger audit_bank after insert or update or delete on public.bank_details
  for each row execute function public.audit_row('payroll', 'bank_details', 'user_id', '', '', 'account_holder,account_number,bank_name,ifsc,branch,account_type', '', 'user_id');

drop trigger if exists audit_payslips on public.payslips;
create trigger audit_payslips after insert or update or delete on public.payslips
  for each row execute function public.audit_row('payroll', 'payslip', 'user_id', '', '', 'working_days,lop_days,earnings,deductions,gross,total_deduction,net,disbursed_at', '', 'id');

-- Documents: uploads, deletions and every time a file is opened (never the file itself).
drop trigger if exists audit_documents on public.vault_documents;
create trigger audit_documents after insert or update or delete on public.vault_documents
  for each row execute function public.audit_row('documents', 'document', 'user_id', '', 'doc_type,title,expiry_on', 'storage_path,file_name', '', 'id');

drop trigger if exists audit_doc_views on public.vault_access_log;
create trigger audit_doc_views after insert on public.vault_access_log
  for each row execute function public.audit_row('documents', 'document_view', '', '', '', '', 'document_viewed', 'id');

-- Tickets and PIPs: status changes only. Ticket text and PIP text are never copied.
drop trigger if exists audit_tickets on public.tickets;
create trigger audit_tickets after update on public.tickets
  for each row execute function public.audit_row('tickets', 'ticket', 'user_id', 'status', 'status,assignee_id', '', '', 'id');

drop trigger if exists audit_pips on public.pips;
create trigger audit_pips after insert or update on public.pips
  for each row execute function public.audit_row('pip', 'pip', 'employee_id', 'status', 'status,start_date,end_date', 'reason', '', 'id');

-- Grants. The app can only read (RLS above decides who sees what); writes come from the triggers.
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;
grant select, delete on public.audit_log to service_role;
