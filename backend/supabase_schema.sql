-- ANVAY Smart Urban Mobility — Supabase PostgreSQL Schema
-- Paste and run this once in Supabase Dashboard -> SQL Editor.

create table if not exists public.vehicles (
  id bigserial primary key,
  vehicle_code text unique not null,
  vehicle_type text not null,
  lane_id text not null,
  speed_kmh double precision not null default 0,
  position_x double precision not null default 0,
  position_y double precision not null default 0,
  visibility_factor double precision not null default 1.0,
  status text not null default 'active',
  updated_at timestamptz not null default now()
);

create table if not exists public.traffic_events (
  id bigserial primary key,
  corridor_name text not null,
  density_pct integer not null,
  avg_speed_kmh integer not null,
  congestion_level text not null,
  recommended_signal text not null,
  source text not null default 'Central Engine',
  created_at timestamptz not null default now()
);

create table if not exists public.driver_alerts (
  id bigserial primary key,
  driver_id text not null default 'DRV-01',
  alert_type text not null,
  eye_closure_sec double precision not null default 0,
  severity text not null default 'info',
  message text not null,
  source text not null default 'Driver Engine',
  acknowledged boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.lane_violations (
  id bigserial primary key,
  vehicle_code text not null,
  violation_type text not null,
  lane_from text not null,
  lane_to text not null,
  confidence double precision not null default 0.9,
  severity text not null default 'warning',
  source text not null default 'Lane Engine',
  created_at timestamptz not null default now()
);

create table if not exists public.safety_warnings (
  id bigserial primary key,
  module text not null,
  severity text not null,
  title text not null,
  description text not null,
  risk_score integer not null default 0,
  visibility_score integer not null default 100,
  ttc_seconds double precision,
  v2v_broadcast boolean not null default false,
  source text not null default 'Safety Engine',
  acknowledged boolean not null default false,
  created_at timestamptz not null default now()
);
