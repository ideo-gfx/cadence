-- Welcome email: remembers who already got it, so nobody gets it twice. Safe to run more than once.
create table if not exists public.welcome_emails (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  sent_at timestamptz not null default now()
);
alter table public.welcome_emails enable row level security;
-- Only the server (service role) writes; admins and HR can read who got it.
drop policy if exists "admin hr read welcome" on public.welcome_emails;
create policy "admin hr read welcome" on public.welcome_emails for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.is_hr)));
grant select on public.welcome_emails to authenticated;
grant all on public.welcome_emails to service_role;
