-- PIP leadership approval. Needs 0034-0036 first. Safe to run more than once.
-- New plans now go: manager creates -> leadership approves -> employee sees and accepts.
--  * status gets a new value 'awaiting_leadership' (a plan waiting for leadership to approve).
--  * leadership_id / leadership_note / leadership_decided_at record the decision.
-- Plans that already exist keep their current status, so nothing changes for them.

alter table public.pips drop constraint if exists pips_status_check;
alter table public.pips add constraint pips_status_check
  check (status in ('draft','awaiting_leadership','awaiting_acceptance','accepted','on_track','at_risk','completed'));

alter table public.pips add column if not exists leadership_id uuid references public.profiles (id) on delete set null;
alter table public.pips add column if not exists leadership_note text not null default '';
alter table public.pips add column if not exists leadership_decided_at timestamptz;

grant select on public.pips to authenticated;
grant all on public.pips to service_role;
