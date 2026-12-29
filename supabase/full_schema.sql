-- LabGuard Full Combined Schema (Migrations 001 -> 012)
-- Paste this ENTIRE script into a NEW Supabase project's SQL Editor and click RUN once.
-- Safe to run on an empty database (idempotent with IF NOT EXISTS).

create extension if not exists "pgcrypto";

-- ============================================================
-- 1. Core Tables (batches, students, computers, sessions, audit_logs)
-- ============================================================
create table if not exists public.batches (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.batches(id) on delete cascade,
  roll_no text not null,
  full_name text not null,
  password_hash text,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  suspended_until timestamptz,
  is_suspended_indefinitely boolean not null default false,
  suspension_reason text,
  suspended_at timestamptz,
  created_at timestamptz not null default now(),
  unique (batch_id, roll_no)
);

create table if not exists public.computers (
  id uuid primary key default gen_random_uuid(),
  pc_name text not null unique,
  machine_token_hash text not null unique,
  status text not null default 'offline' check (status in ('online', 'offline', 'locked')),
  last_heartbeat_at timestamptz,
  active_session_id uuid,
  active_app text,
  active_window_title text,
  active_domain text,
  running_apps jsonb not null default '[]'::jsonb,
  last_activity_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  computer_id uuid not null references public.computers(id) on delete cascade,
  login_time timestamptz not null default now(),
  logout_time timestamptz,
  last_seen_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'closed')),
  logout_reason text check (
    logout_reason in (
      'normal',
      'forced',
      'shutdown',
      'unexpected_shutdown',
      'schedule',
      'idle',
      'disconnect',
      'suspended'
    )
  )
);

-- Link computers.active_session_id -> sessions.id (created after both tables exist)
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'computers_active_session_id_fkey'
  ) then
    alter table public.computers
      add constraint computers_active_session_id_fkey
      foreign key (active_session_id) references public.sessions(id) on delete set null;
  end if;
end $$;

create unique index if not exists idx_sessions_one_active_per_student
  on public.sessions (student_id)
  where (status = 'active');

create unique index if not exists idx_sessions_one_active_per_computer
  on public.sessions (computer_id)
  where (status = 'active');

create index if not exists idx_students_batch_id on public.students (batch_id);
create index if not exists idx_students_suspension
  on public.students (is_suspended_indefinitely, suspended_until);
create index if not exists idx_sessions_computer_status on public.sessions (computer_id, status);
create index if not exists idx_sessions_login_time on public.sessions (login_time desc);
create index if not exists idx_sessions_student_login on public.sessions (student_id, login_time desc);
create index if not exists idx_sessions_reason on public.sessions (logout_reason);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_type text not null check (actor_type in ('admin', 'student', 'computer', 'system')),
  actor_id text not null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_action_actor_created
  on public.audit_logs (action, actor_id, created_at desc);

-- ============================================================
-- 2. Administrator Permission Requests
-- ============================================================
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

create unique index if not exists idx_perm_one_pending_per_pc_resource
  on public.permission_requests (computer_id, resource_type)
  where (status = 'pending');

create index if not exists idx_perm_status_requested
  on public.permission_requests (status, requested_at desc);

create index if not exists idx_perm_session_status
  on public.permission_requests (session_id, status);

-- ============================================================
-- 3. App & Website Usage Monitoring
-- ============================================================
create table if not exists public.session_app_usage (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  app_name text not null,
  total_seconds integer not null default 0 check (total_seconds >= 0),
  last_used_at timestamptz not null default now(),
  unique (session_id, app_name)
);

create table if not exists public.session_website_usage (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  domain text not null,
  last_title text,
  total_seconds integer not null default 0 check (total_seconds >= 0),
  last_visited_at timestamptz not null default now(),
  unique (session_id, domain)
);

create index if not exists idx_app_usage_session on public.session_app_usage (session_id, total_seconds desc);
create index if not exists idx_web_usage_session on public.session_website_usage (session_id, total_seconds desc);

-- ============================================================
-- 4. Website Blocking
-- ============================================================
create table if not exists public.blocked_websites (
  id uuid primary key default gen_random_uuid(),
  domain text not null,
  include_subdomains boolean not null default true,
  scope text not null default 'global' check (scope in ('global', 'computer')),
  computer_id uuid references public.computers(id) on delete cascade,
  reason text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (
    (scope = 'global' and computer_id is null) or
    (scope = 'computer' and computer_id is not null)
  )
);

create unique index if not exists idx_blocked_websites_global_unique
  on public.blocked_websites (domain)
  where (scope = 'global' and is_active = true);

create unique index if not exists idx_blocked_websites_pc_unique
  on public.blocked_websites (computer_id, domain)
  where (scope = 'computer' and is_active = true);

-- ============================================================
-- 5. Scheduled Computer Locking
-- ============================================================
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

-- ============================================================
-- 6. Live Screen View Signaling
-- ============================================================
create table if not exists public.screen_view_sessions (
  id uuid primary key default gen_random_uuid(),
  computer_id uuid not null references public.computers(id) on delete cascade,
  status text not null default 'pending' check (
    status in ('pending', 'signaling', 'webrtc_live', 'fallback_live', 'closed')
  ),
  offer_sdp jsonb,
  answer_sdp jsonb,
  pc_ice_candidates jsonb not null default '[]'::jsonb,
  admin_ice_candidates jsonb not null default '[]'::jsonb,
  fallback_frame_data text,
  fallback_frame_seq integer not null default 0,
  requested_at timestamptz not null default now(),
  heartbeat_at timestamptz not null default now(),
  closed_at timestamptz
);

create index if not exists idx_screen_view_computer_active
  on public.screen_view_sessions (computer_id, status)
  where (status <> 'closed');

-- ============================================================
-- 7. Backup Logs & Admin Password Settings
-- ============================================================
create table if not exists public.backup_logs (
  id uuid primary key default gen_random_uuid(),
  backup_type text not null check (backup_type in ('manual_download', 'google_drive', 'monthly_cron')),
  period_from date not null,
  period_to date not null,
  file_name text not null,
  status text not null check (status in ('success', 'failed')),
  drive_file_url text,
  session_count integer not null default 0,
  error_message text,
  created_at timestamptz not null default now()
);

create index if not exists idx_backup_logs_created on public.backup_logs (created_at desc);

create table if not exists public.admin_settings (
  id integer primary key check (id = 1),
  password_hash text,
  updated_at timestamptz not null default now()
);

-- ============================================================
-- 8. Row Level Security & service_role Grants
-- ============================================================
alter table public.batches enable row level security;
alter table public.students enable row level security;
alter table public.computers enable row level security;
alter table public.sessions enable row level security;
alter table public.audit_logs enable row level security;
alter table public.permission_requests enable row level security;
alter table public.session_app_usage enable row level security;
alter table public.session_website_usage enable row level security;
alter table public.blocked_websites enable row level security;
alter table public.schedules enable row level security;
alter table public.schedule_computers enable row level security;
alter table public.screen_view_sessions enable row level security;
alter table public.backup_logs enable row level security;
alter table public.admin_settings enable row level security;

grant usage on schema public to service_role;
grant all privileges on table
  public.batches,
  public.students,
  public.computers,
  public.sessions,
  public.audit_logs,
  public.permission_requests,
  public.session_app_usage,
  public.session_website_usage,
  public.blocked_websites,
  public.schedules,
  public.schedule_computers,
  public.screen_view_sessions,
  public.backup_logs,
  public.admin_settings
to service_role;
grant all privileges on all sequences in schema public to service_role;
