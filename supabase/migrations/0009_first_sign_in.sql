-- Temporary passwords: when an admin adds someone or resets their password,
-- the person must choose their own password before using Cadence.
-- Existing people aren't affected. Safe to run more than once.

alter table public.profiles
  add column if not exists must_change_password boolean not null default false;

-- Called after someone sets their own password. Only clears your own flag.
create or replace function public.password_changed()
returns void language sql security definer set search_path = public as $$
  update public.profiles set must_change_password = false where id = auth.uid();
$$;

grant execute on function public.password_changed() to authenticated, service_role;

-- Tell Supabase's API about the change straight away.
notify pgrst, 'reload schema';
