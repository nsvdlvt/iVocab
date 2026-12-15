-- A plan can exist before any test content. Keep answer keys outside the Data API.
create table if not exists public.practice_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  sources text[] not null,
  state jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
alter table public.practice_sessions enable row level security;
revoke all on public.practice_sessions from anon, authenticated, public;
create index if not exists practice_sessions_recent on public.practice_sessions(user_id,updated_at desc);
