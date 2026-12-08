-- Feature 5: Student Login and Session History
-- Run this in your Supabase SQL Editor AFTER 004_feature4_monitoring.sql

alter table public.sessions
  drop constraint if exists sessions_logout_reason_check;

alter table public.sessions
  add constraint sessions_logout_reason_check
  check (logout_reason in ('normal', 'forced', 'shutdown', 'unexpected_shutdown', 'schedule', 'idle', 'disconnect'));

create index if not exists idx_sessions_login_time on public.sessions (login_time desc);
create index if not exists idx_sessions_student_login on public.sessions (student_id, login_time desc);
create index if not exists idx_sessions_reason on public.sessions (logout_reason);
