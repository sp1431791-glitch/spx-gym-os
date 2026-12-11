-- Owner password recovery without an email provider: a one-time recovery code, stored hashed.
alter table users add column if not exists recovery_hash text;
