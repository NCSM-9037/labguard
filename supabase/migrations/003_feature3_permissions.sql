-- Feature 3: Administrator Permission System
-- Run this in your Supabase SQL Editor AFTER 001_feature1_core.sql

create table if not exists public.permission_requests (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  computer_id uuid not null references public.computers(id) on delete cascade,
  resource_type text not null check (resource_type in ('task_manager', 'settings', 'usb_storage', 'command_prompt')),
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'expired', 'revoked')),
  duration_minutes integer not null default 10 check (duration_minutes between 1 and 120),
  admin_note text,
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  expires_at timestamptz
);

-- Allow at most 1 pending request per computer + resource type at a time
create unique index if not exists idx_perm_one_pending_per_pc_resource
  on public.permission_requests (computer_id, resource_type)
  where (status = 'pending');

create index if not exists idx_perm_status_requested
  on public.permission_requests (status, requested_at desc);

create index if not exists idx_perm_session_status
  on public.permission_requests (session_id, status);

alter table public.permission_requests enable row level security;

grant all privileges on table public.permission_requests to service_role;
grant all privileges on all sequences in schema public to service_role;
