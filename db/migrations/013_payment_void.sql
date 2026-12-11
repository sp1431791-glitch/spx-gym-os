-- A wrong payment can be voided instead of deleted, so the receipt keeps its number and the reason
-- stays on record. Voided payments are excluded from every total, because every total counts only
-- payments with status 'paid'.
alter table payments add column if not exists void_reason text;
alter table payments add column if not exists voided_at timestamptz;
alter table payments add column if not exists voided_by uuid references users(id) on delete set null;
