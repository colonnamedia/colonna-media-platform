# Google Ads introductory onboarding

The two Google Ads pages identify service-based and brick-and-mortar businesses as the audience and note product/e-commerce service is coming soon.

The introductory inquiry triggers the welcome template; its personalized link expires after 14 days. The link opens the confirmation page without changing records. A submitted choice plus the authorization checkbox records confirmation on the original inquiry. It does not change the existing sales pipeline stage. The call option is a request, not a confirmed appointment.

## Preview and release
- Run `npm test` and `npm run build`.
- Apply `database/crm-google-ads-confirmation.sql` to the dedicated CRM database before deploying this feature.
- Configure a private, randomly generated `GOOGLE_ADS_CONFIRMATION_SECRET` (at least 32 characters) on the server.
- Existing email switches: `LEAD_AUTOREPLY_ENABLED`, `LEAD_AUTOREPLY_FROM`, `GOOGLE_ADS_INTRO_EMAIL_ENABLED`, `LEAD_DELIVERY_DISABLED`.
- Owner confirmation notification uses `GOOGLE_ADS_CONFIRMATION_NOTIFICATION_ENABLED` and the same configured sender. Leave outbound delivery disabled during staging. Review the exact test email recipient, sender and content before an actual send.
- Preview environments never dispatch email. The mock integration test checks the inquiry, email link, confirmation, owner notification and deduplication without sending mail.
- Confirmed interest stays saved when notification delivery fails; the admin inquiry displays confirmation and details. A failed notification is logged, not automatically retried.
- The introductory welcome template is scoped to the free introductory offer; other offer options retain their existing acknowledgment.
