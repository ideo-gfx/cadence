-- CPIN (Cadence PIN): a 4-digit PIN that unlocks the app on a device.
-- The PIN is stored only as a salted hash. The tables are read and written by
-- the server with the service role, never directly by people, so they have
-- row-level security on and no policies. People ask "do I have a CPIN?"
-- through the has_cpin() function below.

create table if not exists public.cpins (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  pin_hash text not null,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.cpin_resets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0
);

alter table public.cpins enable row level security;
alter table public.cpin_resets enable row level security;

revoke all on public.cpins, public.cpin_resets from anon, authenticated;
grant select, insert, update, delete on public.cpins, public.cpin_resets to service_role;

create or replace function public.has_cpin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.cpins where user_id = auth.uid());
$$;

grant execute on function public.has_cpin() to authenticated, service_role;
