-- Provider events contain recipient-level status, separate from the owner's Bcc copy.
create table if not exists public.crm_email_delivery_events (
  id uuid primary key default gen_random_uuid(),
  webhook_id text not null unique,
  provider_id text not null,
  recipient text not null,
  event text not null check (event in ('email.sent', 'email.delivered', 'email.delivery_delayed', 'email.bounced', 'email.failed', 'email.suppressed')),
  occurred_at timestamptz not null,
  reason text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists crm_email_delivery_provider on public.crm_email_delivery_events (provider_id, recipient, occurred_at desc);
alter table public.crm_email_delivery_events enable row level security;
revoke all on public.crm_email_delivery_events from anon, authenticated;
grant select, insert on public.crm_email_delivery_events to service_role;
