alter table public.jobs
  add column if not exists payment_method text;

alter table public.jobs
  add column if not exists payment_status text;

update public.jobs
set
  payment_method = coalesce(payment_method, 'ONLINE'),
  payment_status = coalesce(payment_status, 'COLLECTED')
where status = 'COMPLETED';
