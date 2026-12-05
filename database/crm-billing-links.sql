-- Owner-only references to Stripe-hosted checkout links. Stripe remains the billing source of truth.
create table if not exists public.crm_billing_links (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  contact_id uuid not null references public.crm_contacts(id),
  job_id uuid references public.crm_jobs(id),
  stripe_link_id text not null unique,
  stripe_customer_id text not null default '',
  url text not null,
  label text not null,
  amount_cents bigint not null check (amount_cents > 0),
  interval text not null check (interval in ('one-time', 'monthly')),
  active boolean not null default true
);
create index if not exists crm_billing_links_contact on public.crm_billing_links(contact_id, created_at desc);
alter table public.crm_billing_links enable row level security;
revoke all on public.crm_billing_links from anon, authenticated;
grant all on public.crm_billing_links to service_role;
