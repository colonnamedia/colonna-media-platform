-- Payment activity is keyed to the exact Stripe link and CRM job, never to an email match.
-- A Stripe account ID is retained so future accounts cannot mix legal entities.
create table if not exists public.crm_stripe_checkouts (
  session_id text primary key,
  stripe_account_id text not null,
  billing_link_id uuid not null references public.crm_billing_links(id),
  stripe_customer_id text not null,
  subscription_id text,
  created_at timestamptz not null default now(),
  unique (stripe_account_id, subscription_id)
);
create table if not exists public.crm_stripe_transactions (
  id uuid primary key default gen_random_uuid(),
  stripe_account_id text not null,
  source_type text not null check (source_type in ('checkout', 'invoice')),
  source_id text not null,
  billing_link_id uuid not null references public.crm_billing_links(id),
  contact_id uuid not null references public.crm_contacts(id),
  job_id uuid not null references public.crm_jobs(id),
  stripe_customer_id text not null,
  subscription_id text,
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (stripe_account_id, source_type, source_id)
);
create table if not exists public.crm_stripe_pending_invoices (
  invoice_id text primary key,
  stripe_account_id text not null,
  subscription_id text not null,
  stripe_customer_id text not null,
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null,
  occurred_at timestamptz not null
);
create index if not exists crm_stripe_transactions_contact on public.crm_stripe_transactions(contact_id, occurred_at desc);
create index if not exists crm_stripe_pending_subscription on public.crm_stripe_pending_invoices(stripe_account_id, subscription_id);
alter table public.crm_stripe_checkouts enable row level security;
alter table public.crm_stripe_transactions enable row level security;
alter table public.crm_stripe_pending_invoices enable row level security;
revoke all on public.crm_stripe_checkouts, public.crm_stripe_transactions, public.crm_stripe_pending_invoices from anon, authenticated;
grant all on public.crm_stripe_checkouts, public.crm_stripe_transactions, public.crm_stripe_pending_invoices to service_role;
