-- Feature 11: Excel Export & Google Drive Backup Logs
-- Run this in your Supabase SQL Editor AFTER 009_feature9_screen_streams.sql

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

alter table public.backup_logs enable row level security;

grant all privileges on table public.backup_logs to service_role;
grant all privileges on all sequences in schema public to service_role;
