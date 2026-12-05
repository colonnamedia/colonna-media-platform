-- Connect an immutable agreement draft with a selected Stripe-hosted payment link.
-- The checkout URL is returned to the signer only after the signature is saved.
alter table public.crm_agreements add column if not exists billing_link_id uuid references public.crm_billing_links(id);
