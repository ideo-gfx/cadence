-- Expense claims and reimbursements (IP-17).
--  * expense_claims: one claim per submission (title, status, who approved, when it was paid).
--  * expense_items: the individual expenses in a claim (date, category, amount, project, receipt).
--  * expense_limits: optional monthly limit per category, set by HR or admin.
-- Flow: draft -> pending (manager) -> approved -> paid. A manager can also send a claim back
-- ("changes") or reject it. People with no manager skip straight to approved. HR and admins pay.
-- Receipts live in the private Storage bucket "expenses", under <person id>/<claim id>/.
-- Needs 0001-0019 first. Safe to run more than once. Grants are at the end.

create or replace function public.expenses_can_pay()
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_is_admin() or public.current_is_hr();
$$;
create or replace function public.expenses_can_view_all()
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_is_admin() or public.current_is_hr() or public.current_role_is('executive');
$$;

-- 1. Claims. -------------------------------------------------------------------
create table if not exists public.expense_claims (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  title        text not null check (length(trim(title)) > 0),
  state        text not null default 'draft' check (state in ('draft','pending','changes','approved','paid','rejected')),
  total        numeric(12, 2) not null default 0,
  submitted_at timestamptz,
  reviewed_by  uuid references public.profiles (id) on delete set null,
  reviewed_at  timestamptz,
  review_note  text not null default '',
  paid_by      uuid references public.profiles (id) on delete set null,
  paid_at      timestamptz,
  paid_on      date,
  pay_ref      text not null default '',
  created_at   timestamptz not null default now()
);
create index if not exists expense_claims_user_idx on public.expense_claims (user_id, created_at desc);
create index if not exists expense_claims_state_idx on public.expense_claims (state);
alter table public.expense_claims enable row level security;

drop policy if exists "read own, team or all claims" on public.expense_claims;
create policy "read own, team or all claims" on public.expense_claims for select
  using (user_id = auth.uid() or public.can_review(user_id) or public.expenses_can_view_all());
-- People start and edit their own claim only while it is a draft or sent back.
drop policy if exists "start own claim" on public.expense_claims;
create policy "start own claim" on public.expense_claims for insert
  with check (user_id = auth.uid() and state = 'draft');
drop policy if exists "edit own open claim" on public.expense_claims;
create policy "edit own open claim" on public.expense_claims for update
  using (user_id = auth.uid() and state in ('draft','changes'))
  with check (user_id = auth.uid() and state in ('draft','changes'));
drop policy if exists "delete own draft claim" on public.expense_claims;
create policy "delete own draft claim" on public.expense_claims for delete
  using (user_id = auth.uid() and state = 'draft');

-- Can I see this claim? Used by the items table and by receipt storage.
create or replace function public.expense_claim_visible(p_claim uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.expense_claims c
     where c.id = p_claim
       and (c.user_id = auth.uid() or public.can_review(c.user_id) or public.expenses_can_view_all()));
$$;
create or replace function public.expense_claim_editable(p_claim uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.expense_claims c
     where c.id = p_claim and c.user_id = auth.uid() and c.state in ('draft','changes'));
$$;

-- 2. Items. --------------------------------------------------------------------
create table if not exists public.expense_items (
  id            uuid primary key default gen_random_uuid(),
  claim_id      uuid not null references public.expense_claims (id) on delete cascade,
  spent_on      date not null,
  category      text not null check (category in ('travel','meals','client','internet','software','office','other')),
  amount        numeric(12, 2) not null check (amount > 0),
  project_id    uuid references public.projects (id) on delete set null,
  billable      boolean not null default false,
  notes         text not null default '',
  receipt_path  text,
  receipt_name  text,
  created_at    timestamptz not null default now()
);
create index if not exists expense_items_claim_idx on public.expense_items (claim_id);
alter table public.expense_items enable row level security;
drop policy if exists "read visible items" on public.expense_items;
create policy "read visible items" on public.expense_items for select
  using (public.expense_claim_visible(claim_id));
drop policy if exists "manage items of own open claim" on public.expense_items;
create policy "manage items of own open claim" on public.expense_items for all
  using (public.expense_claim_editable(claim_id)) with check (public.expense_claim_editable(claim_id));

-- 3. Monthly limits per category (null = no limit). ---------------------------
create table if not exists public.expense_limits (
  category      text primary key check (category in ('travel','meals','client','internet','software','office','other')),
  monthly_limit numeric(12, 2) check (monthly_limit is null or monthly_limit >= 0)
);
insert into public.expense_limits (category, monthly_limit) values
  ('travel', null), ('meals', 5000), ('client', null), ('internet', 1500), ('software', null), ('office', null), ('other', null)
on conflict (category) do nothing;
alter table public.expense_limits enable row level security;
drop policy if exists "signed-in people read limits" on public.expense_limits;
create policy "signed-in people read limits" on public.expense_limits for select using (auth.uid() is not null);
drop policy if exists "hr edits limits" on public.expense_limits;
create policy "hr edits limits" on public.expense_limits for all
  using (public.expenses_can_pay()) with check (public.expenses_can_pay());

-- 4. Submit. Checks the rules, then sends the claim to the manager (or approves it
--    straight away when the person has no manager). ----------------------------------
create or replace function public.submit_expense_claim(p_id uuid)
returns public.expense_claims
language plpgsql security definer set search_path = public as $$
declare
  c public.expense_claims;
  n int;
  v_total numeric;
  v_has_manager boolean;
begin
  select * into c from public.expense_claims where id = p_id and user_id = auth.uid();
  if c.id is null then raise exception 'Claim not found.'; end if;
  if c.state not in ('draft','changes') then raise exception 'This claim was already sent.'; end if;
  select count(*), coalesce(sum(amount), 0) into n, v_total from public.expense_items where claim_id = p_id;
  if n = 0 then raise exception 'Add at least one expense.'; end if;
  if exists (select 1 from public.expense_items where claim_id = p_id and spent_on > public.team_today()) then
    raise exception 'An expense is dated in the future.';
  end if;
  if exists (select 1 from public.expense_items where claim_id = p_id and spent_on < public.team_today() - 30) then
    raise exception 'Claims must be raised within 30 days of the expense. Ask HR to help with older ones.';
  end if;
  if exists (select 1 from public.expense_items where claim_id = p_id and amount > 500 and receipt_path is null) then
    raise exception 'Add a receipt for every expense above Rs 500.';
  end if;
  select manager_id is not null into v_has_manager from public.profiles where id = c.user_id;
  update public.expense_claims
     set total = v_total,
         state = case when v_has_manager then 'pending' else 'approved' end,
         submitted_at = now(),
         review_note = '',
         reviewed_by = case when v_has_manager then null else reviewed_by end,
         reviewed_at = case when v_has_manager then null else now() end
   where id = p_id returning * into c;
  return c;
end $$;

-- 5. Review. Approve, send back or reject. Never your own claim. ------------------------
create or replace function public.review_expense_claim(p_id uuid, p_action text, p_note text default '')
returns public.expense_claims
language plpgsql security definer set search_path = public as $$
declare c public.expense_claims;
begin
  if p_action not in ('approve','changes','reject') then raise exception 'Unknown action.'; end if;
  if p_action <> 'approve' and length(trim(coalesce(p_note, ''))) = 0 then
    raise exception 'Say why, so the person knows what to fix.';
  end if;
  select * into c from public.expense_claims where id = p_id;
  if c.id is null or c.state <> 'pending' then raise exception 'This claim is not waiting for review.'; end if;
  if c.user_id = auth.uid() then raise exception 'You cannot review your own claim.'; end if;
  if not (public.can_review(c.user_id)) then raise exception 'You do not review this person.'; end if;
  update public.expense_claims
     set state = case p_action when 'approve' then 'approved' when 'changes' then 'changes' else 'rejected' end,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(coalesce(p_note, ''))
   where id = p_id returning * into c;
  return c;
end $$;

-- 6. Pay. HR and admins mark approved claims as paid. ---------------------------------
create or replace function public.pay_expense_claims(p_ids uuid[], p_paid_on date, p_ref text default '')
returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.expenses_can_pay() then raise exception 'Only HR and admins can mark claims as paid.'; end if;
  if p_paid_on is null then raise exception 'Choose the payment date.'; end if;
  update public.expense_claims
     set state = 'paid', paid_by = auth.uid(), paid_at = now(), paid_on = p_paid_on, pay_ref = trim(coalesce(p_ref, ''))
   where id = any(p_ids) and state = 'approved' and user_id <> auth.uid();
  get diagnostics n = row_count;
  return n;
end $$;

-- 7. Private receipts bucket. Files go under <person id>/<claim id>/… -----------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('expenses', 'expenses', false, 5242880, array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public = false, file_size_limit = 5242880,
  allowed_mime_types = array['application/pdf','image/jpeg','image/png'];

drop policy if exists "expenses read" on storage.objects;
create policy "expenses read" on storage.objects for select to authenticated
  using (bucket_id = 'expenses' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.expenses_can_view_all()
    or public.can_review(((storage.foldername(name))[1])::uuid)));
drop policy if exists "expenses own upload" on storage.objects;
create policy "expenses own upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'expenses' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "expenses own delete" on storage.objects;
create policy "expenses own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'expenses' and (storage.foldername(name))[1] = auth.uid()::text);

-- 8. Alerts: let "expenses" be a notification category. -----------------------------------
alter table public.notifications drop constraint if exists notifications_category_check;
alter table public.notifications add constraint notifications_category_check
  check (category in ('timesheet','leave','profile','payroll','attendance','documents','expenses','reminder','system'));
alter table public.notification_prefs drop constraint if exists notification_prefs_category_check;
alter table public.notification_prefs add constraint notification_prefs_category_check
  check (category in ('timesheet','leave','profile','payroll','attendance','documents','expenses','email_digest'));

-- 9. Grants. ----------------------------------------------------------------------------
grant select, insert, update, delete on public.expense_claims to authenticated;
grant select, insert, update, delete on public.expense_items to authenticated;
grant select, insert, update, delete on public.expense_limits to authenticated;
grant execute on function public.expenses_can_pay() to authenticated, service_role;
grant execute on function public.expenses_can_view_all() to authenticated, service_role;
grant execute on function public.expense_claim_visible(uuid) to authenticated, service_role;
grant execute on function public.expense_claim_editable(uuid) to authenticated, service_role;
grant execute on function public.submit_expense_claim(uuid) to authenticated;
grant execute on function public.review_expense_claim(uuid, text, text) to authenticated;
grant execute on function public.pay_expense_claims(uuid[], date, text) to authenticated;
