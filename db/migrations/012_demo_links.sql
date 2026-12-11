-- Demo links: one random URL that signs a visitor in to a demo gym, so a gym owner can look
-- around without a password. A link can be switched off (revoked_at) and it stops working by itself.
create table if not exists demo_links (
  token        text primary key,
  gym_id       uuid not null references gyms(id) on delete cascade,
  user_id      uuid not null references users(id) on delete cascade,
  role         text not null check (role in ('owner','staff','member')),
  label        text,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  uses         integer not null default 0,
  last_used_at timestamptz
);
create index if not exists demo_links_gym_idx on demo_links (gym_id);
