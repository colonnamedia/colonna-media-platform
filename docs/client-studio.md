# Colonna Media Client Studio

## Current scope (December 5, 2026)

The protected `/admin` workspace manages contacts, inquiries, jobs, payments already received, owner-attached Stripe payment links, lead reporting, social links, and manually approved service follow-up emails. The public Service and Payment Terms page remains at `/service-payment-terms` for checkout and client reference.

The agreement workflow is restored. The owner creates a new draft from a job, selects an active Stripe link that matches the client, job, and price, reviews the immutable snapshot, previews the client signing page, and uses the private practice signing page. A practice signature generates a marked test PDF without signing the client draft. After confirming the wording, the owner reviews the complete email and explicitly approves one client invitation. The invitation contains both the one-time private signing URL and the verified Stripe checkout URL as a fallback. The client opens `/sign` without an admin login, signs, receives a PDF copy, and is taken to Stripe after the signed PDF and signature record are saved. The confirmation screen has a checkout button if navigation does not complete. The client authorizes card charges separately on Stripe. The signing URL cannot be opened again after signing, but the checkout URL remains in the original email.

Two older MASRATH agreement drafts remain in the private `crm_agreements` table. They have no attached Stripe checkout. Copy one as a new draft and select the verified MASRATH billing link rather than issuing an older draft. No customer messages were sent or agreements signed during development. The public terms page remains independent of the private signing flow.

## Access and data

- Owner login uses the pinned Supabase user and server-verified Google Authenticator AAL2. Anonymous and other authenticated users cannot access the CRM tables directly.
- Inquiries are stored separately from contacts with page, service, campaign, referrer, and available click IDs. The admin keeps contact status and notes when a new inquiry is associated with an existing contact.
- Contact and inquiry archive/restore, job status and manual payment records remain available.
- Lead reporting filters by page, service, campaign, and date and exports CSV. It does not claim visit-to-lead rates without connected visit data.
- Service follow-ups and agreement invitations are initiated from the protected admin. The owner reviews the complete sender, recipients, subject, HTML design, and text before approving each individual test or client email. A signed agreement is visible in the admin; no automatic signed-notification email is sent.
- Stripe links can be attached to a contact and optional job. The owner can review a full branded payment-link email, send an optional owner-only test, and approve one specific client send. The client email Bccs the owner. A delivery event records provider acceptance, not receipt or payment. Stripe remains the source of truth for checkout, subscriptions, invoices, and taxes; the CRM does not create those or sync payment status. A recurring payment link collects its first payment when the customer authorizes checkout, then Stripe generates future recurring bills.
- The owner must verify a newly attached Stripe link's actual product, amount, interval, active state, and checkout terms in Stripe before sending. Hiding a CRM link only hides the CRM send controls; deactivate the link in Stripe separately if needed.
- Existing agreement wording templates remain stored in the database and are used for new draft wording. The Email follow-ups tab lists the available manual service messages.

## Operations

This repository is connected to the Vercel production project and the dedicated Colonna Media CRM Supabase project. Apply `database/crm-billing-links.sql` and then `database/crm-agreement-checkout.sql` before deploying the combined flow. Preserve `crm_agreements`, `crm_templates`, stored PDFs, and historical events. Stripe billing status is not synchronized into the CRM; check Stripe before recording payments. Do a complete owner practice signature and verify the PDF before the first real client invitation.
