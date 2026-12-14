-- December 14 (Ivy has to enter her email every time): on iPhone the Home Screen app keeps its own sign-in, separate
-- from Safari. Tapping the button in the sign-in email signs in Safari, not the Home Screen app. Now the app that asked
-- for the email waits, and signs itself in as soon as she taps the email's button (on any browser or phone).
-- Server only (no policies: only the service key reads it).
create table if not exists public.signin_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  secret_hash text not null,
  standalone boolean not null default false,
  approved_at timestamptz,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists signin_requests_user_id_idx on public.signin_requests (user_id);
alter table public.signin_requests enable row level security;
