-- Feature 7: Scheduled Computer Locking
-- Run this in your Supabase SQL Editor AFTER 006_feature6_websites.sql

create table if not exists public.schedules (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  scope text not null default 'global' check (scope in ('global', 'selected')),
  days_of_week integer[] not null,
  start_time text not null,
  end_time text not null,
  timezone text not null default 'Asia/Kolkata',
  is_paused boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (cardinality(days_of_week) >= 1)
);

create table if not exists public.schedule_computers (
  schedule_id uuid not null references public.schedules(id) on delete cascade,
  computer_id uuid not null references public.computers(id) on delete cascade,
  primary key (schedule_id, computer_id)
);

create index if not exists idx_schedules_active on public.schedules (is_paused, scope);
create index if not exists idx_schedule_computers_pc on public.schedule_computers (computer_id);

-- Ensure 'schedule' logout_reason is permitted
alter table public.sessions
  drop constraint if exists sessions_logout_reason_check;

alter table public.sessions
  add constraint sessions_logout_reason_check
  check (logout_reason in ('normal', 'forced', 'shutdown', 'unexpected_shutdown', 'schedule', 'idle', 'disconnect'));

alter table public.schedules enable row level security;
alter table public.schedule_computers enable row level security;

grant all privileges on table public.schedules to service_role;
grant all privileges on table public.schedule_computers to service_role;
grant all privileges on all sequences in schema public to service_role;
