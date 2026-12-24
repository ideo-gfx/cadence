-- Joining form and document verification.
--  * joining_forms: one per person HR has sent the form to.
--  * joining_companies: previous employers, with dates and CTC.
--  * joining_items: one row per uploaded file (ID proofs, education, certificates, letters).
-- Employees never write these tables directly: every change goes through the functions below,
-- which only touch the signed-in person's own rows and only while the row is editable.
-- HR and admins verify or send back (never their own). Leadership views. Managers see nothing.
-- Needs 0001-0045 first. Safe to run more than once. BA and GA share this database: it only
-- adds to what the current GA app uses.

-- 1. Tables. -------------------------------------------------------------------
create table if not exists public.joining_forms (
  user_id       uuid primary key references public.profiles (id) on delete cascade,
  status        text not null default 'sent' check (status in ('sent','draft','submitted','returned')),
  first_company boolean not null default false,
  joined_on     date,
  ideo_ctc      numeric(14,2) check (ideo_ctc >= 0),
  consent_at    timestamptz,
  sent_by       uuid references public.profiles (id) on delete set null,
  sent_at       timestamptz not null default now(),
  submitted_at  timestamptz,
  updated_at    timestamptz not null default now()
);

create table if not exists public.joining_companies (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.joining_forms (user_id) on delete cascade,
  company    text not null default '',
  role       text not null default '',
  started_on date,
  ended_on   date,
  ctc        numeric(14,2) check (ctc >= 0),
  created_at timestamptz not null default now()
);
create index if not exists joining_companies_user_idx on public.joining_companies (user_id);

create table if not exists public.joining_items (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.joining_forms (user_id) on delete cascade,
  slot         text not null check (slot in ('aadhaar','passport','sslc','puc','ug','pg','cert','exp_offer','exp_relieving','ideo_letter')),
  company_id   uuid references public.joining_companies (id) on delete cascade,
  title        text not null default '',
  org          text not null default '',
  year         int check (year between 1950 and 2100),
  storage_path text,
  file_name    text,
  status       text not null default 'draft' check (status in ('draft','submitted','verified','returned')),
  hr_note      text not null default '',
  checked_by   uuid references public.profiles (id) on delete set null,
  checked_at   timestamptz,
  created_at   timestamptz not null default now(),
  check ((slot in ('exp_offer','exp_relieving')) = (company_id is not null))
);
create index if not exists joining_items_user_idx on public.joining_items (user_id);
create unique index if not exists joining_items_one_per_slot on public.joining_items (user_id, slot)
  where slot not in ('cert','exp_offer','exp_relieving');
create unique index if not exists joining_items_one_per_company on public.joining_items (company_id, slot)
  where company_id is not null;
create unique index if not exists joining_items_one_per_file on public.joining_items (storage_path)
  where storage_path is not null;

alter table public.joining_forms enable row level security;
alter table public.joining_companies enable row level security;
alter table public.joining_items enable row level security;

drop policy if exists "read own or all joining forms" on public.joining_forms;
create policy "read own or all joining forms" on public.joining_forms for select
  using (user_id = auth.uid() or public.vault_can_view());
drop policy if exists "read own or all joining companies" on public.joining_companies;
create policy "read own or all joining companies" on public.joining_companies for select
  using (user_id = auth.uid() or public.vault_can_view());
drop policy if exists "read own or all joining items" on public.joining_items;
create policy "read own or all joining items" on public.joining_items for select
  using (user_id = auth.uid() or public.vault_can_view());

-- No insert, update or delete for the app: only the functions below write.
revoke all on public.joining_forms, public.joining_companies, public.joining_items from anon, authenticated;
grant select on public.joining_forms, public.joining_companies, public.joining_items to authenticated;
grant all on public.joining_forms, public.joining_companies, public.joining_items to service_role;

-- 2. Helpers. ------------------------------------------------------------------
-- The signed-in person's own form, locked for the rest of the transaction.
create or replace function public.joining_mine() returns public.joining_forms
language plpgsql security definer set search_path = public as $$
declare f public.joining_forms;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and active) then
    raise exception 'Sign in again.';
  end if;
  select * into f from public.joining_forms where user_id = auth.uid() for update;
  if not found then raise exception 'HR has not sent you the joining form yet.'; end if;
  return f;
end $$;
revoke all on function public.joining_mine() from public, anon, authenticated;

create or replace function public.joining_touch(p_status text) returns void
language sql security definer set search_path = public as $$
  update public.joining_forms
     set status = case when p_status = 'sent' then 'draft' else p_status end, updated_at = now()
   where user_id = auth.uid();
$$;
revoke all on function public.joining_touch(text) from public, anon, authenticated;

-- 3. HR sends the form. Returns the people who did not have it yet. ---------------
create or replace function public.joining_send(p_users uuid[]) returns setof uuid
language plpgsql security definer set search_path = public as $$
begin
  if not public.vault_can_manage()
     or not exists (select 1 from public.profiles where id = auth.uid() and active) then
    raise exception 'Only HR and admins can send the joining form.';
  end if;
  return query
    insert into public.joining_forms (user_id, sent_by, joined_on)
    select p.id, auth.uid(), p.joined_on from public.profiles p where p.id = any(p_users) and p.active
    on conflict (user_id) do nothing
    returning user_id;
end $$;

-- 4. The employee fills it in. ---------------------------------------------------
create or replace function public.joining_save_details(p_first_company boolean, p_joined_on date, p_ctc numeric)
returns void language plpgsql security definer set search_path = public as $$
declare f public.joining_forms := public.joining_mine();
begin
  if f.status in ('sent','draft') then
    update public.joining_forms set first_company = coalesce(p_first_company, false), joined_on = p_joined_on, ideo_ctc = p_ctc
     where user_id = f.user_id;
  elsif f.status = 'returned' and exists (select 1 from public.joining_items
        where user_id = f.user_id and slot = 'ideo_letter' and status in ('returned','draft')) then
    if p_first_company is distinct from f.first_company then raise exception 'That can no longer be changed.'; end if;
    if (p_joined_on, p_ctc) is not distinct from (f.joined_on, f.ideo_ctc) then return; end if;
    update public.joining_forms set joined_on = p_joined_on, ideo_ctc = p_ctc where user_id = f.user_id;
    update public.joining_items set status = 'draft' where user_id = f.user_id and slot = 'ideo_letter';
  else
    raise exception 'This is locked while HR checks it.';
  end if;
  perform public.joining_touch(f.status);
end $$;

create or replace function public.joining_save_company(
  p_id uuid, p_company text, p_role text, p_started_on date, p_ended_on date, p_ctc numeric
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  f public.joining_forms := public.joining_mine();
  c public.joining_companies;
  new_id uuid;
begin
  if p_ended_on < p_started_on then raise exception 'The relieving date is before the joining date.'; end if;
  if p_id is null then
    if f.status not in ('sent','draft') then raise exception 'This is locked while HR checks it.'; end if;
    if (select count(*) from public.joining_companies where user_id = f.user_id) >= 20 then raise exception 'That is too many companies.'; end if;
    insert into public.joining_companies (user_id, company, role, started_on, ended_on, ctc)
    values (f.user_id, left(trim(coalesce(p_company,'')), 200), left(trim(coalesce(p_role,'')), 200), p_started_on, p_ended_on, p_ctc)
    returning id into new_id;
    perform public.joining_touch(f.status);
    return new_id;
  end if;
  select * into c from public.joining_companies where id = p_id and user_id = f.user_id;
  if not found then raise exception 'Company not found.'; end if;
  if (left(trim(coalesce(p_company,'')), 200), left(trim(coalesce(p_role,'')), 200), p_started_on, p_ended_on, p_ctc)
     is not distinct from (c.company, c.role, c.started_on, c.ended_on, c.ctc) then
    return p_id;
  end if;
  if not (f.status in ('sent','draft') or (f.status = 'returned' and exists (
       select 1 from public.joining_items where company_id = p_id and status in ('returned','draft')))) then
    raise exception 'This is locked while HR checks it.';
  end if;
  update public.joining_companies
     set company = left(trim(coalesce(p_company,'')), 200), role = left(trim(coalesce(p_role,'')), 200),
         started_on = p_started_on, ended_on = p_ended_on, ctc = p_ctc
   where id = p_id;
  -- Changed details have to be checked again.
  update public.joining_items set status = 'draft', checked_by = null, checked_at = null where company_id = p_id;
  perform public.joining_touch(f.status);
  return p_id;
end $$;

create or replace function public.joining_remove_company(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare f public.joining_forms := public.joining_mine();
begin
  if f.status not in ('sent','draft') then raise exception 'This is locked while HR checks it.'; end if;
  delete from public.joining_companies where id = p_id and user_id = f.user_id;
  perform public.joining_touch(f.status);
end $$;

-- p_path null keeps the file already there. p_id is only needed for certificates.
create or replace function public.joining_save_item(
  p_slot text, p_id uuid, p_company uuid, p_title text, p_org text, p_year int, p_path text, p_file_name text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  f public.joining_forms := public.joining_mine();
  it public.joining_items;
  found_it boolean;
  new_id uuid;
  t text := left(trim(coalesce(p_title,'')), 200);
  o text := left(trim(coalesce(p_org,'')), 200);
begin
  if p_company is not null and not exists (select 1 from public.joining_companies where id = p_company and user_id = f.user_id) then
    raise exception 'Company not found.';
  end if;
  if p_path is not null then
    if p_path not like f.user_id::text || '/joining/%' or p_path like '%..%'
       or not exists (select 1 from storage.objects where bucket_id = 'vault' and name = p_path) then
      raise exception 'Upload the file again.';
    end if;
  end if;

  if p_slot = 'cert' then
    select * into it from public.joining_items where id = p_id and user_id = f.user_id and slot = 'cert';
    if p_id is not null and not found then raise exception 'Certificate not found.'; end if;
  else
    select * into it from public.joining_items
     where user_id = f.user_id and slot = p_slot and company_id is not distinct from p_company;
  end if;
  found_it := it.id is not null;

  if found_it and p_path is null and (t, o, p_year) is not distinct from (it.title, it.org, it.year) then
    return it.id;
  end if;
  if not (f.status in ('sent','draft') or (f.status = 'returned' and found_it and it.status in ('returned','draft'))) then
    raise exception 'This is locked while HR checks it.';
  end if;

  if found_it then
    update public.joining_items
       set title = t, org = o, year = p_year, status = 'draft', checked_by = null, checked_at = null,
           storage_path = coalesce(p_path, storage_path),
           file_name = case when p_path is null then file_name else left(p_file_name, 200) end
     where id = it.id;
    new_id := it.id;
  else
    if (select count(*) from public.joining_items where user_id = f.user_id) >= 80 then raise exception 'That is too many files.'; end if;
    insert into public.joining_items (user_id, slot, company_id, title, org, year, storage_path, file_name)
    values (f.user_id, p_slot, p_company, t, o, p_year, p_path, case when p_path is null then null else left(p_file_name, 200) end)
    returning id into new_id;
  end if;
  perform public.joining_touch(f.status);
  return new_id;
end $$;

create or replace function public.joining_remove_item(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare f public.joining_forms := public.joining_mine();
begin
  if f.status not in ('sent','draft') then raise exception 'This is locked while HR checks it.'; end if;
  delete from public.joining_items where id = p_id and user_id = f.user_id;
  perform public.joining_touch(f.status);
end $$;

-- 5. Submit. Locks everything and starts background verification. -----------------
create or replace function public.joining_submit(p_consent boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  f public.joining_forms := public.joining_mine();
  missing text[] := '{}';
  s text;
  label text;
begin
  if f.status not in ('sent','draft','returned') then raise exception 'You have already submitted the form.'; end if;
  if f.consent_at is null and not coalesce(p_consent, false) then raise exception 'Tick the confirmation box first.'; end if;
  if exists (select 1 from public.joining_items where user_id = f.user_id and status = 'returned') then
    raise exception 'Upload again the files HR sent back.';
  end if;

  if f.joined_on is null then missing := missing || 'joining date at IDEO'::text; end if;
  if f.ideo_ctc is null then missing := missing || 'CTC in your IDEO letter'::text; end if;
  foreach s in array array['aadhaar','sslc','puc','ug','ideo_letter'] loop
    label := case s when 'aadhaar' then 'Aadhaar' when 'sslc' then 'SSLC' when 'puc' then '12th or diploma'
                    when 'ug' then 'UG degree' else 'IDEO offer or appraisal letter' end;
    if not exists (select 1 from public.joining_items where user_id = f.user_id and slot = s and storage_path is not null
                   and (s not in ('sslc','puc','ug') or (org <> '' and year is not null))) then
      missing := missing || label;
    end if;
  end loop;
  if exists (select 1 from public.joining_items where user_id = f.user_id and slot = 'cert' and (title = '' or storage_path is null)) then
    missing := missing || 'name and file for every certification'::text;
  end if;
  if exists (select 1 from public.joining_items where user_id = f.user_id and slot = 'pg'
             and storage_path is null and (org <> '' or year is not null)) then
    missing := missing || 'PG certificate (or clear the PG details)'::text;
  end if;
  if not f.first_company then
    if not exists (select 1 from public.joining_companies where user_id = f.user_id) then
      missing := missing || 'a previous company (or tick that IDEO is your first)'::text;
    end if;
    if exists (
      select 1 from public.joining_companies c where c.user_id = f.user_id and (
        c.company = '' or c.role = '' or c.started_on is null or c.ended_on is null or c.ctc is null
        or (select count(*) from public.joining_items i where i.company_id = c.id and i.storage_path is not null) < 2)) then
      missing := missing || 'every detail and both letters for each company'::text;
    end if;
  end if;
  if array_length(missing, 1) > 0 then raise exception 'Still needed: %.', array_to_string(missing, ', '); end if;

  if f.first_company then delete from public.joining_companies where user_id = f.user_id; end if;
  delete from public.joining_items where user_id = f.user_id and storage_path is null;
  update public.joining_items set status = 'submitted', hr_note = '' where user_id = f.user_id and status = 'draft';
  update public.joining_forms
     set status = 'submitted', consent_at = coalesce(consent_at, now()), submitted_at = now(), updated_at = now()
   where user_id = f.user_id;
  insert into public.bgv_status (user_id, status, updated_by, updated_at)
  values (f.user_id, 'in_progress', f.user_id, now())
  on conflict (user_id) do update set status = 'in_progress', updated_by = excluded.updated_by, updated_at = now()
    where public.bgv_status.status <> 'in_progress';
end $$;

-- 6. HR verifies or sends back one file. p_path pins the exact file HR looked at. ----
create or replace function public.joining_review(p_item uuid, p_path text, p_ok boolean, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare it public.joining_items;
begin
  if not public.vault_can_manage()
     or not exists (select 1 from public.profiles where id = auth.uid() and active) then
    raise exception 'Only HR and admins can verify documents.';
  end if;
  select * into it from public.joining_items where id = p_item;
  if not found then raise exception 'That file is no longer there.'; end if;
  if it.user_id = auth.uid() then raise exception 'Someone else has to verify your own documents.'; end if;
  perform 1 from public.joining_forms where user_id = it.user_id for update;
  select * into it from public.joining_items where id = p_item for update;
  if it.storage_path is distinct from p_path then raise exception 'The file has changed. Open it again.'; end if;
  if p_ok then
    if it.status <> 'submitted' then raise exception 'This file is not waiting to be checked.'; end if;
    update public.joining_items set status = 'verified', hr_note = '', checked_by = auth.uid(), checked_at = now() where id = p_item;
  else
    if it.status not in ('submitted','verified') then raise exception 'This file cannot be sent back now.'; end if;
    if trim(coalesce(p_note,'')) = '' then raise exception 'Say what is wrong, so they can fix it.'; end if;
    update public.joining_items
       set status = 'returned', hr_note = left(trim(p_note), 500), checked_by = auth.uid(), checked_at = now() where id = p_item;
    update public.joining_forms set status = 'returned', updated_at = now() where user_id = it.user_id;
    update public.bgv_status set status = 'in_progress', updated_by = auth.uid(), updated_at = now()
     where user_id = it.user_id and status = 'success';
  end if;
  return it.user_id;
end $$;

do $$
declare fn text;
begin
  foreach fn in array array[
    'joining_send(uuid[])', 'joining_save_details(boolean, date, numeric)',
    'joining_save_company(uuid, text, text, date, date, numeric)', 'joining_remove_company(uuid)',
    'joining_save_item(text, uuid, uuid, text, text, int, text, text)', 'joining_remove_item(uuid)',
    'joining_submit(boolean)', 'joining_review(uuid, text, boolean, text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', fn);
    execute format('grant execute on function public.%s to authenticated, service_role', fn);
  end loop;
end $$;

-- 7. Background verification: nobody clears their own, and no "Success" before every file is verified.
create or replace function public.bgv_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if auth.uid() = old.user_id then raise exception 'You cannot remove your own background verification.'; end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if new.user_id <> old.user_id then raise exception 'A verification record cannot be moved to someone else.'; end if;
    if new.status = old.status then return new; end if;
  -- An upsert fires the insert trigger even when the row exists: an unchanged status is not a decision.
  elsif exists (select 1 from public.bgv_status b where b.user_id = new.user_id and b.status = new.status) then
    return new;
  end if;
  if new.status in ('success','failed') and auth.uid() = new.user_id then
    raise exception 'Someone else has to decide your own background verification.';
  end if;
  if new.status = 'success' and exists (
       select 1 from public.joining_forms f where f.user_id = new.user_id and (
         f.status <> 'submitted'
         or exists (select 1 from public.joining_items i where i.user_id = f.user_id and i.status <> 'verified'))) then
    raise exception 'Verify every file in their joining form first.';
  end if;
  return new;
end $$;
revoke all on function public.bgv_guard() from public, anon, authenticated;
drop trigger if exists bgv_guard on public.bgv_status;
create trigger bgv_guard before insert or update or delete on public.bgv_status
  for each row execute function public.bgv_guard();

-- 8. Files. Employees add to their own joining folder while the form is open, can never
--    overwrite, and can delete only a file the form no longer points to.
create or replace function public.joining_can_upload() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.joining_forms f join public.profiles p on p.id = f.user_id
     where f.user_id = auth.uid() and p.active and f.status in ('sent','draft','returned'));
$$;
create or replace function public.joining_file_used(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.joining_items where storage_path = p_name);
$$;
revoke all on function public.joining_can_upload(), public.joining_file_used(text) from public, anon;
grant execute on function public.joining_can_upload(), public.joining_file_used(text) to authenticated, service_role;

drop policy if exists "vault joining insert" on storage.objects;
create policy "vault joining insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'vault' and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] = 'joining' and public.joining_can_upload());
drop policy if exists "vault joining delete" on storage.objects;
create policy "vault joining delete" on storage.objects for delete to authenticated
  using (bucket_id = 'vault' and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] = 'joining' and not public.joining_file_used(name));
-- Restrictive: not even HR or an admin can swap or delete a file the form points to.
drop policy if exists "vault joining files are fixed" on storage.objects;
create policy "vault joining files are fixed" on storage.objects as restrictive for update to authenticated
  using (not (bucket_id = 'vault' and public.joining_file_used(name)))
  with check (not (bucket_id = 'vault' and public.joining_file_used(name)));
drop policy if exists "vault joining files are kept" on storage.objects;
create policy "vault joining files are kept" on storage.objects as restrictive for delete to authenticated
  using (not (bucket_id = 'vault' and public.joining_file_used(name)));

-- 9. A dispute can't arrive already answered.
drop policy if exists "raise own dispute" on public.vault_disputes;
create policy "raise own dispute" on public.vault_disputes for insert
  with check (user_id = auth.uid() and status = 'open' and hr_note = '' and resolved_by is null and resolved_at is null);

-- 10. Audit log (0043). Money, notes and file names: only that they changed.
do $$
begin
  if to_regprocedure('public.audit_row()') is null then return; end if;
  drop trigger if exists audit_joining_forms on public.joining_forms;
  create trigger audit_joining_forms after insert or update on public.joining_forms
    for each row execute function public.audit_row('documents', 'joining_form', 'user_id', 'status', 'status', 'joined_on,ideo_ctc,first_company', '', 'user_id');
  drop trigger if exists audit_joining_companies on public.joining_companies;
  create trigger audit_joining_companies after update or delete on public.joining_companies
    for each row execute function public.audit_row('documents', 'joining_company', 'user_id', '', '', 'company,role,started_on,ended_on,ctc', '', 'id');
  drop trigger if exists audit_joining_items on public.joining_items;
  create trigger audit_joining_items after insert or update or delete on public.joining_items
    for each row execute function public.audit_row('documents', 'joining_item', 'user_id', 'status', 'status,slot', 'title,org,year,storage_path,file_name,hr_note', '', 'id');
  drop trigger if exists audit_bgv on public.bgv_status;
  create trigger audit_bgv after insert or update on public.bgv_status
    for each row execute function public.audit_row('documents', 'bgv', 'user_id', 'status', 'status', 'note', '', 'user_id');
end $$;
