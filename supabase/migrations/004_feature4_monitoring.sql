-- Feature 4: Live Computer Monitoring Dashboard
-- Run this in your Supabase SQL Editor AFTER 003_feature3_permissions.sql

alter table public.computers
  add column if not exists active_session_id uuid references public.sessions(id) on delete set null,
  add column if not exists active_app text,
  add column if not exists active_window_title text,
  add column if not exists active_domain text,
  add column if not exists running_apps jsonb not null default '[]'::jsonb,
  add column if not exists last_activity_at timestamptz;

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

alter table public.session_app_usage enable row level security;
alter table public.session_website_usage enable row level security;

grant all privileges on table public.session_app_usage, public.session_website_usage to service_role;
grant all privileges on all sequences in schema public to service_role;
