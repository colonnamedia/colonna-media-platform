# Colonna Media Client Studio

## Current scope (December 5, 2026)

The protected `/admin` workspace manages contacts, inquiries, jobs, payments already received, lead reporting, social links, and manually approved service follow-up emails. The public Service and Payment Terms page remains at `/service-payment-terms` for checkout and client reference.

The built-in agreement builder and signature service have been retired. `/sign`, `/sign-test`, and `/api/sign` are no longer deployed. The admin cannot create signing links, send agreement invitations, accept signatures, or store new signed PDFs. Use the selected external signature service for new agreements. Do not enter a client signature or signing URL into an inquiry message.

Two older agreement drafts remain in the private `crm_agreements` table. They are read-only under their linked contact profiles; no database records or storage objects were deleted. The owner can review those drafts and download any older signed PDF if one exists. The public terms page is independent of the retired signing flow.

## Access and data

- Owner login uses the pinned Supabase user and server-verified Google Authenticator AAL2. Anonymous and other authenticated users cannot access the CRM tables directly.
- Inquiries are stored separately from contacts with page, service, campaign, referrer, and available click IDs. The admin keeps contact status and notes when a new inquiry is associated with an existing contact.
- Contact and inquiry archive/restore, job status and manual payment records remain available.
- Lead reporting filters by page, service, campaign, and date and exports CSV. It does not claim visit-to-lead rates without connected visit data.
- Service follow-ups are initiated from a contact profile. The owner reviews the complete sender, recipients, subject, HTML design, and text before approving each individual test or client email. No agreement-related email endpoint remains.
- Existing agreement wording templates remain stored in the database only for historical preservation. The Email follow-ups tab lists the currently available manual service messages.

## Operations

This repository is connected to the Vercel production project and the dedicated Colonna Media CRM Supabase project. Do not delete `crm_agreements`, `crm_templates`, stored PDFs, or historical events as part of retiring the signing interface. If signed documents arrive from the external provider later, design their import and permissions separately before changing client records.
