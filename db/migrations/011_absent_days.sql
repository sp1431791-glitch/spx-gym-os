-- Owner's threshold for the "stopped coming" list. Default 7 days.
alter table gyms add column if not exists absent_days int not null default 7;
