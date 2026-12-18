-- PIP check-ins on custom weekdays (for example Mon, Wed, Fri). Needs 0034 first. Safe to run more than once.
-- check_in_days holds ISO weekday numbers: 1 = Monday ... 5 = Friday. Only used when check_in = 'custom'.
alter table public.pips add column if not exists check_in_days int[] not null default '{}';
alter table public.pips drop constraint if exists pips_check_in_check;
alter table public.pips add constraint pips_check_in_check check (check_in in ('weekly','fortnightly','monthly','custom'));
-- No new tables, so no new grants: pips already grants select to authenticated and all to service_role (0034).
