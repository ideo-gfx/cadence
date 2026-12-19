-- Onboarding and offboarding checklists (IP-14). Needs 0001-0038 first. Safe to run more than once.
--  * checklist_template_tasks: the default steps, edited by HR and admins.
--  * checklists: one per person and kind (onboarding or offboarding), copied from the template.
--  * checklist_tasks: the person's own copy of each step, with owner, due date and done state.
-- The server (service role) does all writing. People can read their own checklist.

create table if not exists public.checklist_template_tasks (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('onboarding','offboarding')),
  title      text not null,
  detail     text not null default '',
  phase      text not null,
  owner      text not null check (owner in ('hr','admin','manager','employee','system')),
  -- Days from the anchor: joining date (onboarding) or last working day (offboarding). Negative = before.
  due_offset integer not null default 0,
  -- When set, Cadence ticks the task itself from data it already has.
  auto_key   text,
  position   integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists checklist_template_kind_idx on public.checklist_template_tasks (kind, position);

create table if not exists public.checklists (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  kind         text not null check (kind in ('onboarding','offboarding')),
  anchor_date  date not null,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (user_id, kind)
);

create table if not exists public.checklist_tasks (
  id           uuid primary key default gen_random_uuid(),
  checklist_id uuid not null references public.checklists (id) on delete cascade,
  title        text not null,
  detail       text not null default '',
  phase        text not null,
  owner        text not null check (owner in ('hr','admin','manager','employee','system')),
  due_on       date not null,
  auto_key     text,
  position     integer not null default 0,
  done_at      timestamptz,
  done_by      uuid references public.profiles (id) on delete set null,
  done_auto    boolean not null default false,
  reminded_on  date,
  escalated_on date,
  created_at   timestamptz not null default now()
);
create index if not exists checklist_tasks_idx on public.checklist_tasks (checklist_id, position);
create index if not exists checklist_tasks_open_idx on public.checklist_tasks (due_on) where done_at is null;

alter table public.checklist_template_tasks enable row level security;
alter table public.checklists enable row level security;
alter table public.checklist_tasks enable row level security;

drop policy if exists "read own checklist" on public.checklists;
create policy "read own checklist" on public.checklists for select using (user_id = auth.uid());
drop policy if exists "read own checklist tasks" on public.checklist_tasks;
create policy "read own checklist tasks" on public.checklist_tasks for select
  using (exists (select 1 from public.checklists c where c.id = checklist_id and c.user_id = auth.uid()));
drop policy if exists "read checklist templates" on public.checklist_template_tasks;
create policy "read checklist templates" on public.checklist_template_tasks for select to authenticated using (true);

grant select on public.checklist_template_tasks, public.checklists, public.checklist_tasks to authenticated;
grant all on public.checklist_template_tasks, public.checklists, public.checklist_tasks to service_role;

-- Default steps. Only added when the template is empty, so edits are never overwritten.
insert into public.checklist_template_tasks (kind, title, detail, phase, owner, due_offset, auto_key, position)
select * from (values
  ('onboarding','Offer letter in the vault','Appears when HR uploads it to Documents','Before day 1','hr',-7,'offer_letter',1),
  ('onboarding','Employee ID and login created','Added through People','Before day 1','hr',-5,'account_created',2),
  ('onboarding','Add bank details for payroll','','Before day 1','hr',-3,null,3),
  ('onboarding','Background verification started','Ticks when BGV is not "Not started"','Before day 1','hr',-3,'bgv_started',4),
  ('onboarding','Laptop and software ready','','Before day 1','admin',-1,null,5),
  ('onboarding','Welcome email sent','','Day 1','hr',0,'welcome_email',6),
  ('onboarding','Introduce to the team','','Day 1','manager',0,null,7),
  ('onboarding','ID proof and education documents uploaded','Appears when HR uploads them to Documents','Day 1','hr',0,'id_docs',8),
  ('onboarding','Read the HR policies','Leave, attendance and conduct','Day 1','employee',0,null,9),
  ('onboarding','Set your Cadence PIN','','Day 1','employee',0,'cpin',10),
  ('onboarding','Check your profile and documents are correct','Raise an issue from Documents if anything is wrong','First 30 days','employee',3,null,11),
  ('onboarding','Share your emergency contact','','First 30 days','employee',5,null,12),
  ('onboarding','Assign first project and buddy','','First 30 days','manager',2,null,13),
  ('onboarding','Week 1 check-in with manager','','First 30 days','manager',7,null,14),
  ('onboarding','Confirm leave balance is correct','','First 30 days','hr',9,null,15),
  ('onboarding','Month 1 check-in','','First 30 days','manager',30,null,16),
  ('onboarding','Probation or intern review date agreed','','First 30 days','hr',30,null,17),
  ('offboarding','Resignation accepted','Last working day is set in People','Handover','hr',-30,'resignation',1),
  ('offboarding','Handover plan agreed','','Handover','manager',-21,null,2),
  ('offboarding','Hand over open projects and files','','Handover','manager',-7,null,3),
  ('offboarding','Move tasks to the new owner','','Handover','manager',-1,null,4),
  ('offboarding','Return laptop and accessories','','Property and access','admin',-3,null,5),
  ('offboarding','Remove from shared drives and chat','','Property and access','admin',-1,null,6),
  ('offboarding','Remove from project channels','','Property and access','admin',0,null,7),
  ('offboarding','Cadence access switched off','Happens by itself after the last working day','Property and access','system',1,'access_off',8),
  ('offboarding','Leave balance reviewed','','HR and money','hr',-10,null,9),
  ('offboarding','Exit interview','','HR and money','hr',-3,null,10),
  ('offboarding','Documents and payslips handed over','','HR and money','hr',-1,null,11),
  ('offboarding','Experience and relieving letters','Save them to Documents','HR and money','hr',0,null,12),
  ('offboarding','Full and final settlement','','HR and money','hr',10,null,13),
  ('offboarding','Remove from payroll','','HR and money','hr',10,null,14),
  ('offboarding','Final PF and tax paperwork closed','','HR and money','hr',15,null,15)
) as v(kind, title, detail, phase, owner, due_offset, auto_key, position)
where not exists (select 1 from public.checklist_template_tasks);
