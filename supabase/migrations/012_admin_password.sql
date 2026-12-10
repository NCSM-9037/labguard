-- Optional DB-backed Admin Password Override
-- Run this in your Supabase SQL Editor AFTER previous migrations

create table if not exists public.admin_settings (
  id integer primary key check (id = 1),
  password_hash text,
  updated_at timestamptz not null default now()
);

alter table public.admin_settings enable row level security;

grant all privileges on table public.admin_settings to service_role;
