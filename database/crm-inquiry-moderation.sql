-- Keep questionable submissions available for review without counting them as leads.
alter table public.crm_inquiries
  add column if not exists moderation_status text not null default 'normal'
  check (moderation_status in ('normal', 'suspicious', 'spam'));

create index if not exists crm_inquiries_moderation on public.crm_inquiries(moderation_status, created_at desc);
