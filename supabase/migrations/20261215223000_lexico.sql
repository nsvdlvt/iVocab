-- Server-only, short-lived questions. Run with the database owner used by DATABASE_URL.
create schema if not exists lexico_private;
revoke all on schema lexico_private from public, anon, authenticated;
create table if not exists lexico_private.questions (
  owner_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  created_at timestamptz not null default now(),
  payload jsonb,
  selected text check (selected in ('A','B','C','D')),
  diagnostic jsonb,
  explanations smallint not null default 0,
  lease_until timestamptz,
  primary key(owner_id,id)
);
alter table lexico_private.questions enable row level security;
revoke all on lexico_private.questions from public, anon, authenticated;
create index if not exists lexico_expiry on lexico_private.questions(created_at);
create index if not exists lexico_owner_time on lexico_private.questions(owner_id,created_at);
