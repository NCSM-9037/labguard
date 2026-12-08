-- Feature 9: Live Screen Monitoring & Screenshots
-- Run this in your Supabase SQL Editor AFTER 008_feature8_suspension.sql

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

alter table public.screen_view_sessions enable row level security;

grant all privileges on table public.screen_view_sessions to service_role;
grant all privileges on all sequences in schema public to service_role;
