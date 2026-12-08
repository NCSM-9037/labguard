-- Feature 8: Temporary Student Suspension
-- Run this in your Supabase SQL Editor AFTER 007_feature7_schedules.sql

alter table public.students
  add column if not exists suspended_until timestamptz,
  add column if not exists is_suspended_indefinitely boolean not null default false,
  add column if not exists suspension_reason text,
  add column if not exists suspended_at timestamptz;

create index if not exists idx_students_suspension
  on public.students (is_suspended_indefinitely, suspended_until);

alter table public.sessions
  drop constraint if exists sessions_logout_reason_check;

alter table public.sessions
  add constraint sessions_logout_reason_check
  check (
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
  );
