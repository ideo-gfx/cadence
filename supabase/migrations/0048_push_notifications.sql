-- Push notifications (alerts that arrive while Cadence is closed). Needs 0022 first. Safe to run more than once.
--  * push_subscriptions: one row per browser or installed app that turned push on.
--    The server writes them; a person can see and remove only their own.
--  * push_keys: the one key pair the server signs pushes with. The server creates it
--    on first use. It is secret, so it is deliberately NOT granted to authenticated.

create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "read own push subscriptions" on public.push_subscriptions;
create policy "read own push subscriptions" on public.push_subscriptions for select using (user_id = auth.uid());
drop policy if exists "delete own push subscriptions" on public.push_subscriptions;
create policy "delete own push subscriptions" on public.push_subscriptions for delete using (user_id = auth.uid());

create table if not exists public.push_keys (
  id          int primary key default 1 check (id = 1),
  public_key  text not null,
  private_key text not null
);
alter table public.push_keys enable row level security;
revoke all on public.push_keys from anon, authenticated;

grant select, delete on public.push_subscriptions to authenticated;
grant all on public.push_subscriptions, public.push_keys to service_role;
