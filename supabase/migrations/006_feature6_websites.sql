-- Feature 6: Website Blocking
-- Run this in your Supabase SQL Editor AFTER 005_feature5_session_history.sql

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

alter table public.blocked_websites enable row level security;

grant all privileges on table public.blocked_websites to service_role;
grant all privileges on all sequences in schema public to service_role;
