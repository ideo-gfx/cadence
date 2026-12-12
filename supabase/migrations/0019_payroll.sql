-- Payroll.
--  * pay_items: each person's yearly pay structure as named lines (earnings,
--    variable pay, deductions). HR and admins edit; the person and leadership view.
--  * bank_details: where salary is paid. Same access.
--  * payslips: one row per person per month. HR generates a draft, then marks
--    it disbursed. People only see (and download) their payslip once disbursed.
-- Needs 0001-0018 first. Safe to run more than once. Grants are at the end.

do $$ begin
  create type public.pay_kind as enum ('earning', 'variable', 'deduction');
exception when duplicate_object then null; end $$;

-- Who may see everyone's pay: HR, admins and leadership. Who may change it: HR and admins.
create or replace function public.payroll_can_view()
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_is_admin() or public.current_is_hr() or public.current_role_is('executive');
$$;
create or replace function public.payroll_can_edit()
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_is_admin() or public.current_is_hr();
$$;

-- 1. Pay structure (yearly amounts). ------------------------------------------
create table if not exists public.pay_items (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles (id) on delete cascade,
  kind           public.pay_kind not null,
  name           text not null check (length(trim(name)) > 0),
  annual_amount  numeric(12, 2) not null check (annual_amount >= 0),
  sort           int not null default 0,
  created_at     timestamptz not null default now()
);
create index if not exists pay_items_user_idx on public.pay_items (user_id);
alter table public.pay_items enable row level security;
drop policy if exists "read own or all pay items" on public.pay_items;
create policy "read own or all pay items" on public.pay_items for select
  using (user_id = auth.uid() or public.payroll_can_view());
drop policy if exists "hr edits pay items" on public.pay_items;
create policy "hr edits pay items" on public.pay_items for all
  using (public.payroll_can_edit()) with check (public.payroll_can_edit());

-- 2. Bank details. ------------------------------------------------------------
create table if not exists public.bank_details (
  user_id         uuid primary key references public.profiles (id) on delete cascade,
  account_holder  text not null default '',
  account_number  text not null default '',
  bank_name       text not null default '',
  ifsc            text not null default '',
  branch          text not null default '',
  account_type    text not null default 'Savings',
  updated_at      timestamptz not null default now()
);
alter table public.bank_details enable row level security;
drop policy if exists "read own or all bank details" on public.bank_details;
create policy "read own or all bank details" on public.bank_details for select
  using (user_id = auth.uid() or public.payroll_can_view());
drop policy if exists "hr edits bank details" on public.bank_details;
create policy "hr edits bank details" on public.bank_details for all
  using (public.payroll_can_edit()) with check (public.payroll_can_edit());

-- 3. Payslips. ----------------------------------------------------------------
-- Amounts are a snapshot taken when HR generates the draft, so later pay
-- changes never rewrite an old payslip.
create table if not exists public.payslips (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  month           date not null check (extract(day from month) = 1),
  working_days    numeric(4, 1) not null default 0,
  lop_days        numeric(4, 1) not null default 0,
  earnings        jsonb not null default '[]',
  deductions      jsonb not null default '[]',
  gross           numeric(12, 2) not null default 0,
  total_deduction numeric(12, 2) not null default 0,
  net             numeric(12, 2) not null default 0,
  disbursed_at    timestamptz,
  disbursed_by    uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (user_id, month)
);
alter table public.payslips enable row level security;
-- A person sees their own payslip only after it is disbursed.
drop policy if exists "read own disbursed or all payslips" on public.payslips;
create policy "read own disbursed or all payslips" on public.payslips for select
  using ((user_id = auth.uid() and disbursed_at is not null) or public.payroll_can_view());
drop policy if exists "hr edits payslips" on public.payslips;
create policy "hr edits payslips" on public.payslips for all
  using (public.payroll_can_edit()) with check (public.payroll_can_edit());

-- 4. Grants. ------------------------------------------------------------------
grant select, insert, update, delete on public.pay_items to authenticated;
grant select, insert, update, delete on public.bank_details to authenticated;
grant select, insert, update, delete on public.payslips to authenticated;
grant execute on function public.payroll_can_view() to authenticated, service_role;
grant execute on function public.payroll_can_edit() to authenticated, service_role;
