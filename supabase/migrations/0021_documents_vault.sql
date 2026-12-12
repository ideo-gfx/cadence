-- Documents vault.
--  * vault_documents: offer letters, ID proofs, contracts, certificates and company
--    policies. Files live in the private Storage bucket "vault".
--  * vault_entries: education and experience, one row per qualification or company.
--  * vault_disputes: an employee raises an issue about a document or entry; HR resolves it.
--  * bgv_status: background verification per person, set by HR.
--  * vault_access_log: who opened which file.
-- HR and admins manage everything. Leadership views everyone. An employee sees only their own,
-- view only, and can raise a dispute. Needs 0001-0020 first. Safe to run more than once.

create or replace function public.vault_can_manage()
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_is_admin() or public.current_is_hr();
$$;
create or replace function public.vault_can_view()
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_is_admin() or public.current_is_hr() or public.current_role_is('executive');
$$;

-- 1. Documents (user_id null = company-wide policy). ---------------------------
create table if not exists public.vault_documents (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references public.profiles (id) on delete cascade,
  doc_type    text not null check (doc_type in ('offer_letter','id_proof','address_proof','certificate','contract','policy','other')),
  title       text not null check (length(trim(title)) > 0),
  expiry_on   date,
  storage_path text not null,
  file_name   text not null,
  mime_type   text not null default '',
  size_bytes  bigint not null default 0,
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  check ((doc_type = 'policy') = (user_id is null))
);
create index if not exists vault_documents_user_idx on public.vault_documents (user_id);
alter table public.vault_documents enable row level security;
drop policy if exists "read own, policies or all documents" on public.vault_documents;
create policy "read own, policies or all documents" on public.vault_documents for select
  using (user_id = auth.uid() or user_id is null or public.vault_can_view());
drop policy if exists "hr manages documents" on public.vault_documents;
create policy "hr manages documents" on public.vault_documents for all
  using (public.vault_can_manage()) with check (public.vault_can_manage());

-- 2. Education and experience. -------------------------------------------------
create table if not exists public.vault_entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('education','experience')),
  title       text not null check (length(trim(title)) > 0),  -- qualification or role
  org         text not null check (length(trim(org)) > 0),    -- institution or company
  started_on  date,
  ended_on    date,
  storage_path text,
  file_name   text,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists vault_entries_user_idx on public.vault_entries (user_id);
alter table public.vault_entries enable row level security;
drop policy if exists "read own or all entries" on public.vault_entries;
create policy "read own or all entries" on public.vault_entries for select
  using (user_id = auth.uid() or public.vault_can_view());
drop policy if exists "hr manages entries" on public.vault_entries;
create policy "hr manages entries" on public.vault_entries for all
  using (public.vault_can_manage()) with check (public.vault_can_manage());

-- 3. Disputes. -----------------------------------------------------------------
create table if not exists public.vault_disputes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  ref_kind    text not null default 'other' check (ref_kind in ('document','entry','bgv','other')),
  ref_id      uuid,
  ref_label   text not null default '',
  message     text not null check (length(trim(message)) > 0),
  status      text not null default 'open' check (status in ('open','in_review','resolved')),
  hr_note     text not null default '',
  resolved_by uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists vault_disputes_user_idx on public.vault_disputes (user_id);
alter table public.vault_disputes enable row level security;
drop policy if exists "read own or all disputes" on public.vault_disputes;
create policy "read own or all disputes" on public.vault_disputes for select
  using (user_id = auth.uid() or public.vault_can_view());
drop policy if exists "raise own dispute" on public.vault_disputes;
create policy "raise own dispute" on public.vault_disputes for insert
  with check (user_id = auth.uid() and status = 'open');
drop policy if exists "hr updates disputes" on public.vault_disputes;
create policy "hr updates disputes" on public.vault_disputes for update
  using (public.vault_can_manage()) with check (public.vault_can_manage());

-- 4. Background verification. ---------------------------------------------------
create table if not exists public.bgv_status (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  status     text not null default 'not_started' check (status in ('not_started','in_progress','success','failed')),
  note       text not null default '',
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.bgv_status enable row level security;
drop policy if exists "read own or all bgv" on public.bgv_status;
create policy "read own or all bgv" on public.bgv_status for select
  using (user_id = auth.uid() or public.vault_can_view());
drop policy if exists "hr manages bgv" on public.bgv_status;
create policy "hr manages bgv" on public.bgv_status for all
  using (public.vault_can_manage()) with check (public.vault_can_manage());

-- 5. Access log. ----------------------------------------------------------------
create table if not exists public.vault_access_log (
  id        uuid primary key default gen_random_uuid(),
  viewer_id uuid not null references public.profiles (id) on delete cascade,
  path      text not null,
  label     text not null default '',
  at        timestamptz not null default now()
);
alter table public.vault_access_log enable row level security;
drop policy if exists "log own access" on public.vault_access_log;
create policy "log own access" on public.vault_access_log for insert with check (viewer_id = auth.uid());
drop policy if exists "hr reads access log" on public.vault_access_log;
create policy "hr reads access log" on public.vault_access_log for select using (public.vault_can_manage());

-- 6. Private storage bucket. Files are stored under <person id>/… or policies/… ---
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vault', 'vault', false, 10485760, array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = array['application/pdf','image/jpeg','image/png'];

drop policy if exists "vault read" on storage.objects;
create policy "vault read" on storage.objects for select to authenticated
  using (bucket_id = 'vault' and (
    public.vault_can_view()
    or (storage.foldername(name))[1] = 'policies'
    or (storage.foldername(name))[1] = auth.uid()::text));
drop policy if exists "vault hr writes" on storage.objects;
create policy "vault hr writes" on storage.objects for insert to authenticated
  with check (bucket_id = 'vault' and public.vault_can_manage());
drop policy if exists "vault hr updates" on storage.objects;
create policy "vault hr updates" on storage.objects for update to authenticated
  using (bucket_id = 'vault' and public.vault_can_manage());
drop policy if exists "vault hr deletes" on storage.objects;
create policy "vault hr deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'vault' and public.vault_can_manage());

-- 7. Grants. ---------------------------------------------------------------------
grant select, insert, update, delete on public.vault_documents to authenticated;
grant select, insert, update, delete on public.vault_entries to authenticated;
grant select, insert, update, delete on public.vault_disputes to authenticated;
grant select, insert, update, delete on public.bgv_status to authenticated;
grant select, insert on public.vault_access_log to authenticated;
grant execute on function public.vault_can_manage() to authenticated, service_role;
grant execute on function public.vault_can_view() to authenticated, service_role;
