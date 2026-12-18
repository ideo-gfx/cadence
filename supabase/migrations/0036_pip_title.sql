-- PIP plan title (for example "UX research skill plan"). Needs 0034 first. Safe to run more than once.
alter table public.pips add column if not exists title text not null default '';
-- No new tables, so no new grants: pips already grants select to authenticated and all to service_role (0034).
