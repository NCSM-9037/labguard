-- Feature 1: Core Tables for Automatic Windows Kiosk Login
-- Run this in your Supabase SQL Editor (Database -> SQL Editor -> New Query)

create extension if not exists "pgcrypto";

-- 1. Student Batches
create table if not exists public.batches (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. Students belonging to Batches
create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.batches(id) on delete cascade,
  roll_no text not null,
  full_name text not null,
  password_hash text, -- NULL until first login or after Admin password reset
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  unique (batch_id, roll_no)
);

-- 3. Laboratory Computers
create table if not exists public.computers (
  id uuid primary key default gen_random_uuid(),
  pc_name text not null unique,
  machine_token_hash text not null unique, -- SHA-256 hex digest of per-PC secret token
  status text not null default 'offline' check (status in ('online', 'offline', 'locked')),
  last_heartbeat_at timestamptz,
  created_at timestamptz not null default now()
);

-- 4. Student Login Sessions
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  computer_id uuid not null references public.computers(id) on delete cascade,
  login_time timestamptz not null default now(),
  logout_time timestamptz,
  last_seen_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'closed')),
  logout_reason text check (logout_reason in ('normal', 'forced', 'shutdown', 'schedule', 'idle', 'disconnect'))
);

-- Enforce max 1 active session per student at a time across all lab PCs
create unique index if not exists idx_sessions_one_active_per_student
  on public.sessions (student_id)
  where (status = 'active');

-- Enforce max 1 active session per computer at a time
create unique index if not exists idx_sessions_one_active_per_computer
  on public.sessions (computer_id)
  where (status = 'active');

create index if not exists idx_students_batch_id on public.students (batch_id);
create index if not exists idx_sessions_computer_status on public.sessions (computer_id, status);

-- 5. Security & Admin Audit Logs
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_type text not null check (actor_type in ('admin', 'student', 'computer', 'system')),
  actor_id text not null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Lock down direct public access; server API routes use the Service Role Key.
alter table public.batches enable row level security;
alter table public.students enable row level security;
alter table public.computers enable row level security;
alter table public.sessions enable row level security;
alter table public.audit_logs enable row level security;

-- Ensure service_role explicitly has privileges on all tables (required on newer Supabase projects)
grant usage on schema public to service_role;
grant all privileges on table public.batches, public.students, public.computers, public.sessions, public.audit_logs to service_role;
grant all privileges on all sequences in schema public to service_role;
