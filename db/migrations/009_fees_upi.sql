-- Fee collection without a gateway: the owner sets a UPI ID, the member pays by UPI intent, the owner confirms.
alter type payment_method add value if not exists 'card';
alter table gyms add column if not exists upi_id text;
alter table payments add column if not exists upi_ref text;
