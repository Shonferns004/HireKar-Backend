create table if not exists public.payout_requests (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null,
  worker_name text,
  worker_phone text,
  amount numeric not null check (amount > 0),
  platform_fee numeric not null default 10 check (platform_fee >= 0),
  payout_amount numeric not null default 0 check (payout_amount >= 0),
  note text,
  status text not null default 'PENDING' check (
    status in ('PENDING', 'APPROVED', 'PAID', 'REJECTED')
  ),
  requested_at timestamptz not null default now(),
  processed_at timestamptz
);

alter table public.payout_requests
  add column if not exists platform_fee numeric not null default 10;

alter table public.payout_requests
  add column if not exists payout_amount numeric not null default 0;

update public.payout_requests
set
  platform_fee = coalesce(platform_fee, 10),
  payout_amount = greatest(coalesce(amount, 0) - coalesce(platform_fee, 10), 0)
where payout_amount = 0;

create index if not exists payout_requests_worker_id_idx
  on public.payout_requests(worker_id);

create index if not exists payout_requests_status_idx
  on public.payout_requests(status);
