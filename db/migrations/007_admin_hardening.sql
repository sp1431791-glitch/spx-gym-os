-- Super admin hardening: single-use setup links and a login attempt log.
-- The setup link is stored only as a hash, so it cannot be read back out of the database.
create table if not exists admin_setup_tokens(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists admin_setup_tokens_user on admin_setup_tokens(user_id);

create table if not exists admin_login_attempts(
  id bigserial primary key,
  email text,
  ip text,
  ok boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists admin_login_attempts_email_time on admin_login_attempts(email, created_at desc);
