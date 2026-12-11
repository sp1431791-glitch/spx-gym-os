-- v2 Phase 2: recurring billing. An invoice has a due date; one open invoice per subscription period.
alter table subscription_transactions add column due_on date;
alter table subscription_transactions add column kind text not null default 'renewal';
create unique index subscription_open_invoice on subscription_transactions(subscription_id) where status='pending' and kind='renewal';
