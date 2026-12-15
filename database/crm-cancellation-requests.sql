-- Cancellation is an owner-reviewed request. It does not mutate Stripe billing.
create table if not exists public.crm_cancellation_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  contact_id uuid references public.crm_contacts(id),
  name text not null,
  business text not null default '',
  email text not null,
  service text not null default '',
  details text not null default '',
  status text not null default 'pending' check (status in ('pending','reviewing','resolved')),
  owner_note text not null default '',
  updated_at timestamptz not null default now()
);
create index if not exists crm_cancellation_requests_created on public.crm_cancellation_requests(created_at desc);
create index if not exists crm_cancellation_requests_contact on public.crm_cancellation_requests(contact_id,created_at desc);
alter table public.crm_cancellation_requests enable row level security;
revoke all on public.crm_cancellation_requests from anon,authenticated;
grant all on public.crm_cancellation_requests to service_role;
