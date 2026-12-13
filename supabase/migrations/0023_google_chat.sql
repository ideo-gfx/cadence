-- Google Chat bot. Needs 0001-0022 first. Safe to run more than once.
--  * chat_links: one row per person who opened a DM with the Cadence bot. The bot
--    stores the DM space so alerts can be sent there. `enabled` is the person's
--    "Send alerts to Google Chat" switch (it covers the optional alert categories;
--    the locked reminders are always sent).
--  * report_runs: allow the new reminder job kinds.

create table if not exists public.chat_links (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  space_name text not null,
  enabled    boolean not null default true,
  linked_at  timestamptz not null default now()
);
alter table public.chat_links enable row level security;
drop policy if exists "read own chat link" on public.chat_links;
create policy "read own chat link" on public.chat_links for select using (user_id = auth.uid());
drop policy if exists "update own chat link" on public.chat_links;
create policy "update own chat link" on public.chat_links for update using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, update on public.chat_links to authenticated;
grant all on public.chat_links to service_role;

alter table public.report_runs drop constraint if exists report_runs_kind_check;
