-- Email digest: a per-person switch and a new scheduled job kind. Needs 0001-0030. Safe to run more than once.
alter table public.notification_prefs drop constraint if exists notification_prefs_category_check;
alter table public.notification_prefs add constraint notification_prefs_category_check
  check (category in ('timesheet','leave','profile','payroll','attendance','documents','email_digest'));

alter table public.report_runs drop constraint if exists report_runs_kind_check;
alter table public.report_runs add constraint report_runs_kind_check
  check (kind in ('report','reminder_people','reminder_managers','digest_people'));

grant select, insert, update, delete on public.notification_prefs to authenticated;
grant all on public.notification_prefs, public.report_runs to service_role;
