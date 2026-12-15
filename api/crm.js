import {
  contactSchema,
  jobSchema,
  isActiveJob,
  agreementSchema,
  SERVICES,
} from "../lib/crm/domain.js";
import {
  db,
  configured,
  requireAdmin,
  check,
  body,
  assertOrigin,
  headers,
  fail,
  audit,
  allRows,
  hashToken,
  newToken,
} from "../lib/crm/server.js";
import { linksSchema } from "../lib/site/links-schema.js";
import { DEFAULT_LINKS } from "../lib/site/links-content.js";
import { z } from "zod";
import { FOLLOWUP_TEMPLATES } from "../lib/crm/followup-content.js";
import { followupMail, followupFingerprint } from "../lib/crm/followup-mail.js";
import { billingMail, billingFingerprint } from "../lib/crm/billing-mail.js";
import { agreementMail, mailFingerprint } from "../lib/crm/agreement-mail.js";
import { matchingCheckoutURL } from "../lib/crm/checkout.js";
import { createTestSigningToken, verifyTestSigningToken } from "../lib/crm/test-signing.js";
const billingLinkSchema = z.object({
  contact_id: z.string().uuid(),
  job_id: z.string().uuid().nullable().default(null),
  stripe_link_id: z.string().regex(/^plink_[A-Za-z0-9]+$/),
  stripe_customer_id: z.string().regex(/^cus_[A-Za-z0-9]+$/).or(z.literal("")).default(""),
  url: z.string().url().refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "buy.stripe.com" && url.pathname.length > 1 && !url.search && !url.hash;
  }, "Use a direct Stripe payment link"),
  label: z.string().trim().min(1).max(200),
  amount_cents: z.number().int().positive().max(100000000),
  interval: z.enum(["one-time", "monthly"]),
});
export default async function handler(req, res) {
  headers(res);
  try {
    const action = String(req.query.action || "");
    if (action === "config" && req.method === "GET")
      return res.status(200).json({
        configured: configured(),
        url: configured() ? process.env.CRM_SUPABASE_URL : null,
        key: configured() ? process.env.CRM_SUPABASE_PUBLISHABLE_KEY : null,
        email: "colonnamedia@gmail.com",
      });
    if (!["GET", "POST"].includes(req.method))
      return res.status(405).json({ error: "Method not allowed" });
    assertOrigin(req);
    const client = db();
    const actor = await requireAdmin(req, client);
    if (action === "list" && req.method === "GET") {
      const [contacts, jobs, agreements, inquiries, payments, billingLinks, billingEvents, agreementEvents, followupEvents, templates, deliveryEvents, cancellationRequests] =
        await Promise.all([
          allRows(client, "crm_contacts").then((data) => ({ data })),
          client
            .from("crm_jobs")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(5000),
          client
            .from("crm_agreements")
            .select(
              "id,contact_id,job_id,title,status,created_at,signed_at,expires_at,pdf_path,snapshot,terms_reviewed,billing_link_id",
            )
            .order("created_at", { ascending: false })
            .limit(5000),
          allRows(client, "crm_inquiries").then((data) => ({ data })),
          client
            .from("crm_payments")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(5000),
          client.from("crm_billing_links").select("*").order("created_at", { ascending: false }).limit(5000),
          client.from("crm_events").select("entity_id,event,created_at,details").eq("entity", "contact").in("event", ["billing_test_email_accepted", "billing_email_accepted", "billing_test_email_failed", "billing_email_failed"]).order("created_at", { ascending: false }).limit(5000),
          client.from("crm_events").select("entity_id,event,created_at,details").eq("entity", "agreement").in("event", ["client_email_accepted", "client_email_failed", "signed_notice_approved", "signed_email_accepted", "signed_email_failed"]).order("created_at", { ascending: false }).limit(5000),
          client.from("crm_events").select("entity_id,event,created_at,details").eq("entity", "contact").in("event", ["followup_test_email_accepted", "followup_email_accepted", "followup_test_email_failed", "followup_email_failed"]).order("created_at", { ascending: false }).limit(5000),
          client.from("crm_templates").select("*").order("key"),
          client.from("crm_email_delivery_events").select("provider_id,recipient,event,occurred_at,reason").order("occurred_at", { ascending: false }).limit(1000),
          client.from("crm_cancellation_requests").select("*").order("created_at", { ascending: false }).limit(5000),
        ]);
      return res.status(200).json({
        contacts: check(contacts),
        jobs: check(jobs),
        agreements: check(agreements),
        inquiries: check(inquiries),
        payments: check(payments),
        billing_links: check(billingLinks),
        billing_events: check(billingEvents),
        agreement_events: check(agreementEvents),
        followup_events: check(followupEvents),
        templates: check(templates),
        delivery_events: check(deliveryEvents),
        cancellation_requests: check(cancellationRequests),
      });
    }
    if (action === "links" && req.method === "GET") {
      const record = check(
        await client
          .from("crm_site_content")
          .select("config,version")
          .eq("key", "links")
          .maybeSingle(),
      );
      return res
        .status(200)
        .json(record || { config: DEFAULT_LINKS, version: 0 });
    }
    if (action === "events" && req.method === "GET") {
      const id = z.string().uuid().parse(req.query.id);
      return res
        .status(200)
        .json(
          check(
            await client
              .from("crm_events")
              .select("*")
              .eq("entity_id", id)
              .order("created_at"),
          ),
        );
    }
    if (action === "pdf" && req.method === "GET") {
      const id = z.string().uuid().parse(req.query.id);
      const a = check(
        await client
          .from("crm_agreements")
          .select("pdf_path")
          .eq("id", id)
          .single(),
      );
      if (!a.pdf_path)
        throw Object.assign(new Error("Signed PDF is not available yet"), {
          status: 404,
        });
      const { data, error } = await client.storage
        .from("crm-agreements")
        .download(a.pdf_path);
      if (error) throw Error("Download failed");
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="agreement-${id}.pdf"`,
      );
      return res.status(200).send(Buffer.from(await data.arrayBuffer()));
    }
    if (req.method !== "POST")
      return res.status(405).json({ error: "Method not allowed" });
    const input = body(req);
    if (action === "cancellation-review") {
      const { id, status, owner_note } = z.object({
        id: z.string().uuid(),
        status: z.enum(["pending", "reviewing", "resolved"]),
        owner_note: z.string().trim().max(2000),
      }).parse(input);
      const updated = check(await client.from("crm_cancellation_requests")
        .update({ status, owner_note, updated_at: new Date().toISOString() }).eq("id", id).select().single());
      await audit(client, "cancellation", id, "review_updated", actor.id, { status });
      return res.status(200).json(updated);
    }
    if (action === "inquiry-stage") {
      const { id, stage } = z
        .object({
          id: z.string().uuid(),
          stage: z.enum(["new", "contacted", "qualified", "proposal", "won"]),
        })
        .parse(input);
      return res
        .status(200)
        .json(
          check(
            await client.rpc("crm_set_inquiry_stage", {
              inquiry_id: id,
              next_stage: stage,
              owner_id: actor.id,
            }),
          ),
        );
    }
    if (action === "links-save") {
      const config = linksSchema.parse(input.config);
      const version = z.number().int().nonnegative().parse(input.version);
      const result = await client.rpc("crm_save_links", {
        content: config,
        expected_version: version,
        owner_id: actor.id,
      });
      if (result.error?.code === "40001")
        return res
          .status(409)
          .json({ error: "Content changed. Reload before saving." });
      return res.status(200).json(check(result));
    }
    if (action === "inquiry-moderation") {
      const { id, status } = z.object({
        id: z.string().uuid(),
        status: z.enum(["normal", "suspicious", "spam"]),
      }).parse(input);
      const previous = check(await client.from("crm_inquiries").select("id,moderation_status").eq("id", id).single());
      if (previous.moderation_status === status) return res.status(200).json(previous);
      const result = check(await client.from("crm_inquiries")
        .update({ moderation_status: status }).eq("id", id)
        .select("id,moderation_status").single());
      await audit(client, "inquiry", id, "moderation_changed", actor.id, { from: previous.moderation_status, to: status });
      return res.status(200).json(result);
    }
    if (action === "archive") {
      const { entity, id, archived } = z
        .object({
          entity: z.enum(["contact", "inquiry"]),
          id: z.string().uuid(),
          archived: z.boolean(),
        })
        .parse(input);
      const table = entity === "contact" ? "crm_contacts" : "crm_inquiries";
      if (entity === "contact" && archived) {
        const jobs = check(
          await client
            .from("crm_jobs")
            .select("status,mode,start_date,end_date,auto_close")
            .eq("contact_id", id),
        );
        if (jobs.some((job) => isActiveJob(job)))
          throw Object.assign(
            new Error(
              "Finish or pause active jobs before archiving this contact.",
            ),
            { status: 409 },
          );
      }
      const result = check(
        await client
          .from(table)
          .update({ archived_at: archived ? new Date().toISOString() : null })
          .eq("id", id)
          .select("id,archived_at")
          .single(),
      );
      await audit(
        client,
        entity,
        result.id,
        archived ? "archived" : "restored",
        actor.id,
      );
      return res.status(200).json(result);
    }
    if (action === "billing-link") {
      const record = billingLinkSchema.parse(input);
      check(await client.from("crm_contacts").select("id").eq("id", record.contact_id).single());
      if (record.job_id) check(await client.from("crm_jobs").select("id").eq("id", record.job_id).eq("contact_id", record.contact_id).single());
      const saved = check(await client.from("crm_billing_links").insert(record).select().single());
      await audit(client, "contact", record.contact_id, "billing_link_added", actor.id, { billing_link_id: saved.id, stripe_link_id: saved.stripe_link_id });
      return res.status(200).json(saved);
    }
    if (action === "billing-link-status") {
      const { id, active } = z.object({ id: z.string().uuid(), active: z.boolean() }).parse(input);
      const saved = check(await client.from("crm_billing_links").update({ active }).eq("id", id).select().single());
      await audit(client, "contact", saved.contact_id, active ? "billing_link_reactivated" : "billing_link_hidden", actor.id, { billing_link_id: id });
      return res.status(200).json(saved);
    }
    if (action === "billing-preview" || action === "billing-send") {
      const params = z.object({ billing_link_id: z.string().uuid(), kind: z.enum(["test", "client"]), fingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(), approved: z.literal(true).optional() }).parse(input);
      const link = check(await client.from("crm_billing_links").select("*").eq("id", params.billing_link_id).single());
      if (!link.active) throw Object.assign(new Error("Reactivate the link before preparing an email."), { status: 409 });
      const contact = check(await client.from("crm_contacts").select("id,name,email,business,archived_at").eq("id", link.contact_id).single());
      if (contact.archived_at) throw Object.assign(new Error("Restore this contact before emailing."), { status: 409 });
      z.string().email().parse(contact.email);
      const draft = billingMail(contact, link, params.kind);
      const fingerprint = billingFingerprint(draft);
      if (action === "billing-preview") return res.status(200).json({ draft, fingerprint });
      if (!params.approved || params.fingerprint !== fingerprint) throw Object.assign(new Error("Review the complete email, sender, and recipients before approving this send."), { status: 400 });
      if (process.env.VERCEL_ENV !== "production" || !process.env.RESEND_API_KEY) throw Object.assign(new Error("Billing email delivery is unavailable in this environment"), { status: 503 });
      let sent;
      try { sent = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `billing-${link.id}-${params.kind}-${fingerprint}` },
        body: JSON.stringify({ ...draft, ...(draft.bcc.length ? {} : { bcc: undefined }) }),
      }); } catch {
        await audit(client, "contact", contact.id, params.kind === "test" ? "billing_test_email_failed" : "billing_email_failed", actor.id, { billing_link_id: link.id, to: draft.to, subject: draft.subject });
        throw Object.assign(new Error("Email provider could not be reached. Please retry."), { status: 502 });
      }
      const result = await sent.json().catch(() => ({}));
      if (!sent.ok || !result.id) {
        await audit(client, "contact", contact.id, params.kind === "test" ? "billing_test_email_failed" : "billing_email_failed", actor.id, { billing_link_id: link.id, to: draft.to, subject: draft.subject, provider_status: sent.status });
        throw Object.assign(new Error("Email provider did not accept this email. Check the draft and retry."), { status: 502 });
      }
      try {
        await audit(client, "contact", contact.id, params.kind === "test" ? "billing_test_email_accepted" : "billing_email_accepted", actor.id, { billing_link_id: link.id, stripe_link_id: link.stripe_link_id, provider_id: result.id, to: draft.to, bcc: draft.bcc, subject: draft.subject });
      } catch (error) {
        console.error("Billing email accepted but audit failed", result.id, error);
      }
      return res.status(200).json({ accepted: true, provider_id: result.id });
    }
    if (action === "followup-preview" || action === "followup-send") {
      const params = z.object({
        contact_id: z.string().uuid(),
        service: z.enum(Object.keys(FOLLOWUP_TEMPLATES)),
        kind: z.enum(["test", "client"]),
        fingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
        approved: z.literal(true).optional(),
      }).parse(input);
      const contact = check(await client.from("crm_contacts").select("id,name,email,business,archived_at").eq("id", params.contact_id).single());
      if (contact.archived_at) throw Object.assign(new Error("Restore this contact before sending a follow-up."), { status: 409 });
      z.string().email().parse(contact.email);
      const draft = followupMail(contact, params.service, params.kind);
      const fingerprint = followupFingerprint(draft);
      if (action === "followup-preview") return res.status(200).json({ draft, fingerprint, template: FOLLOWUP_TEMPLATES[params.service].label });
      if (!params.approved || params.fingerprint !== fingerprint)
        throw Object.assign(new Error("Review the full follow-up email, recipients, and sending account before approving this send."), { status: 400 });
      if (process.env.VERCEL_ENV !== "production" || !process.env.RESEND_API_KEY)
        throw Object.assign(new Error("Follow-up email delivery is unavailable in this environment"), { status: 503 });
      let sent;
      try { sent = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", ...(params.kind === "client" ? { "Idempotency-Key": `followup-${contact.id}-${params.service}-${fingerprint}` } : {}) },
        body: JSON.stringify({ ...draft, ...(draft.bcc.length ? {} : { bcc: undefined }) }),
      }); } catch {
        await audit(client, "contact", contact.id, params.kind === "test" ? "followup_test_email_failed" : "followup_email_failed", actor.id, { service: params.service, to: draft.to, subject: draft.subject });
        throw Object.assign(new Error("Email provider could not be reached. Please retry."), { status: 502 });
      }
      const result = await sent.json().catch(() => ({}));
      if (!sent.ok || !result.id) {
        await audit(client, "contact", contact.id, params.kind === "test" ? "followup_test_email_failed" : "followup_email_failed", actor.id, { service: params.service, to: draft.to, subject: draft.subject, provider_status: sent.status });
        throw Object.assign(new Error("Email provider did not accept this follow-up. Check the draft and retry."), { status: 502 });
      }
      try {
        await audit(client, "contact", contact.id, params.kind === "test" ? "followup_test_email_accepted" : "followup_email_accepted", actor.id, {
          provider_id: result.id, service: params.service, to: draft.to, bcc: draft.bcc, subject: draft.subject,
        });
      } catch (error) {
        console.error("Follow-up email accepted but audit failed", result.id, error);
      }
      return res.status(200).json({ accepted: true, provider_id: result.id });
    }
    if (action === "contact" || action === "job") {
      const table = action === "contact" ? "crm_contacts" : "crm_jobs";
      const data = (action === "contact" ? contactSchema : jobSchema).parse(
        input,
      );
      let result;
      if (input.id) {
        const id = z.string().uuid().parse(input.id);
        result = check(
          await client.from(table).update(data).eq("id", id).select().single(),
        );
      } else
        result = check(await client.from(table).insert(data).select().single());
      await audit(
        client,
        action,
        result.id,
        input.id ? "updated" : "created",
        actor.id,
      );
      return res.status(200).json(result);
    }
    if (action === "template") {
      const t = z
        .object({
          key: z.enum(["master", ...Object.keys(SERVICES)]),
          body: z.string().trim().min(20).max(50000),
        })
        .parse(input);
      check(
        await client
          .from("crm_templates")
          .upsert({ ...t, updated_at: new Date().toISOString() }),
      );
      return res.status(200).json({ ok: true });
    }
    if (action === "agreement") {
      const data = agreementSchema.parse(input);
      const contact = check(
        await client
          .from("crm_contacts")
          .select("*")
          .eq("id", data.contact_id)
          .single(),
      );
      const job = check(
        await client
          .from("crm_jobs")
          .select("*")
          .eq("id", data.job_id)
          .eq("contact_id", contact.id)
          .single(),
      );
      if (
        data.total_cents === 0 &&
        (job.mode !== "recurring" || job.monthly_cents <= 0)
      )
        throw Object.assign(
          new Error("A positive project total or recurring fee is required"),
          { status: 400 },
        );
      if (data.billing_link_id) {
        const link = check(await client.from("crm_billing_links").select("id,contact_id,job_id,amount_cents,interval,active").eq("id", data.billing_link_id).single());
        if (!link.active || link.contact_id !== contact.id || link.job_id !== job.id ||
          (job.mode === "recurring" ? link.interval !== "monthly" || link.amount_cents !== job.monthly_cents : link.interval !== "one-time" || link.amount_cents !== data.total_cents))
          throw Object.assign(new Error("Stripe link must be active and match this client, job, and agreement price."), { status: 400 });
      }
      const snapshot = {
        title: data.title,
        agreement_date: data.agreement_date,
        client: {
          name: contact.name,
          email: contact.email,
          business: contact.business,
        },
        job,
        services: job.services.map((s) => SERVICES[s]),
        total_cents: data.total_cents,
        payments: data.payments,
        terms: data.terms,
      };
      const saved = check(
        await client
          .from("crm_agreements")
          .insert({ ...data, snapshot, status: "draft" })
          .select("id")
          .single(),
      );
      await audit(client, "agreement", saved.id, "draft_created", actor.id);
      return res.status(200).json(saved);
    }
    if (action === "agreement-review") {
      const id = z.string().uuid().parse(input.id);
      const a = check(await client.from("crm_agreements").select("id,status,snapshot").eq("id", id).single());
      if (a.status !== "draft") throw Object.assign(new Error("Only saved drafts can be confirmed for sending."), { status: 409 });
      if (/\[[^\]]+\]|DRAFT —|Specify /i.test(a.snapshot.terms))
        throw Object.assign(new Error("This draft contains unfinished wording. Create a corrected draft before sending."), { status: 400 });
      check(await client.from("crm_agreements").update({ terms_reviewed: true }).eq("id", id).eq("status", "draft").select("id").single());
      await audit(client, "agreement", id, "wording_reviewed", actor.id);
      return res.status(200).json({ ok: true });
    }
    if (action === "issue") {
      const id = z.string().uuid().parse(input.id);
      const a = check(
        await client
          .from("crm_agreements")
          .select("*")
          .eq("id", id)
          .single(),
      );
      if (!["draft", "issued"].includes(a.status))
        throw Object.assign(new Error("This agreement can no longer be sent."), { status: 409 });
      if (!a.terms_reviewed)
        throw Object.assign(
          new Error("Review and confirm the saved agreement wording before sending to the client."),
          { status: 400 },
        );
      if (!a.billing_link_id)
        throw Object.assign(new Error("Attach a matching Stripe link in a new draft before sending this combined flow."), { status: 400 });
      const checkout = check(await client.from("crm_billing_links").select("contact_id,job_id,amount_cents,interval,active").eq("id", a.billing_link_id).single());
      if (!checkout.active || checkout.contact_id !== a.contact_id || checkout.job_id !== a.job_id ||
        (a.snapshot.job.mode === "recurring" ? checkout.interval !== "monthly" || checkout.amount_cents !== a.snapshot.job.monthly_cents : checkout.interval !== "one-time" || checkout.amount_cents !== a.snapshot.total_cents))
        throw Object.assign(new Error("The Stripe checkout no longer matches this agreement."), { status: 409 });
      if (/\[[^\]]+\]|DRAFT —|Specify /i.test(a.snapshot.terms))
        throw Object.assign(new Error("This draft contains unfinished wording. Create a corrected draft before sending."), { status: 400 });
      const previous = check(await client.from("crm_events").select("id").eq("entity_id", id).eq("event", "client_email_accepted").limit(1));
      if (previous.length) throw Object.assign(new Error("The client email was already accepted for delivery."), { status: 409 });
      const token = newToken();
      const expires = new Date(Date.now() + 30 * 86400000).toISOString();
      check(
        await client
          .from("crm_agreements")
          .update({
            status: "issued",
            token_hash: hashToken(token),
            expires_at: expires,
          })
          .eq("id", id)
          .eq("status", a.status)
          .select("id")
          .single(),
      );
      await audit(client, "agreement", id, a.status === "draft" ? "link_created" : "link_renewed", actor.id, {
        expires_at: expires,
      });
      return res.status(200).json({
        url: `${process.env.CRM_PUBLIC_ORIGIN || "https://www.colonnamedia.com"}/sign#${token}`,
      });
    }
    if (action === "signed-notice-preview" || action === "signed-notice-approve") {
      const params = z.object({ id: z.string().uuid(), fingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(), approved: z.literal(true).optional() }).parse(input);
      const a = check(await client.from("crm_agreements").select("*").eq("id", params.id).single());
      if (!["draft", "issued"].includes(a.status)) throw Object.assign(new Error("This notification can only be approved before signing."), { status: 409 });
      const draft = agreementMail(a, "signed");
      const fingerprint = mailFingerprint(draft);
      if (action === "signed-notice-preview") return res.status(200).json({ draft, fingerprint });
      if (!params.approved || params.fingerprint !== fingerprint)
        throw Object.assign(new Error("Review the complete signed notification, sender, and recipient before approving this specific email."), { status: 400 });
      const previous = check(await client.from("crm_events").select("id").eq("entity", "agreement").eq("entity_id", a.id).eq("event", "signed_notice_approved").limit(1));
      if (previous.length) throw Object.assign(new Error("Signed notification was already approved for this agreement."), { status: 409 });
      await audit(client, "agreement", a.id, "signed_notice_approved", actor.id, { fingerprint, from: draft.from, to: draft.to, subject: draft.subject });
      return res.status(200).json({ approved: true });
    }
    if (action === "mail-preview" || action === "mail-send") {
      const params = z.object({
        id: z.string().uuid(),
        kind: z.enum(["test", "client", "signed"]),
        token: z.string().max(200).optional(),
        fingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
        signed_notice_fingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
        approved: z.literal(true).optional(),
      }).parse(input);
      const a = check(await client.from("crm_agreements").select("*").eq("id", params.id).single());
      if (params.kind === "test" && a.status !== "draft" ||
          params.kind === "client" && a.status !== "issued" ||
          params.kind === "signed" && (a.status !== "signed" || !a.pdf_path))
        throw Object.assign(new Error("Agreement status changed. Refresh and review it again."), { status: 409 });
      let signingURL = "";
      if (params.kind === "test") {
        const testToken = action === "mail-preview" ? createTestSigningToken(a.id) : params.token;
        if (verifyTestSigningToken(testToken) !== a.id)
          throw Object.assign(new Error("Test signing link is invalid"), { status: 404 });
        signingURL = `https://www.colonnamedia.com/sign-test#${testToken}`;
      } else if (params.kind === "client") {
        if (!params.token || hashToken(params.token) !== a.token_hash || new Date(a.expires_at) <= new Date())
          throw Object.assign(new Error("Signing link is unavailable. Create a new agreement revision."), { status: 409 });
        signingURL = `https://www.colonnamedia.com/sign#${params.token}`;
      }
      let checkoutURL = "";
      if (params.kind === "client") {
        const link = check(await client.from("crm_billing_links")
          .select("url,active,contact_id,job_id,amount_cents,interval")
          .eq("id", a.billing_link_id).single());
        checkoutURL = matchingCheckoutURL(a, link);
        if (!checkoutURL) throw Object.assign(new Error("Attached checkout no longer matches this agreement. Review the payment link before sending."), { status: 409 });
      }
      const draft = agreementMail(a, params.kind, signingURL, checkoutURL);
      const fingerprint = mailFingerprint(draft);
      const signedNotice = params.kind === "client" ? agreementMail(a, "signed") : null;
      const signedNoticeFingerprint = signedNotice ? mailFingerprint(signedNotice) : null;
      if (action === "mail-preview") return res.status(200).json({ draft, fingerprint, ...(signedNotice ? { signed_notice: signedNotice, signed_notice_fingerprint: signedNoticeFingerprint } : {}), ...(params.kind === "test" ? { test_token: signingURL.split("#")[1] } : {}) });
      if (!params.approved || params.fingerprint !== fingerprint)
        throw Object.assign(new Error("Review the full email, recipients, and sending account before approving this send."), { status: 400 });
      if (signedNotice && params.signed_notice_fingerprint !== signedNoticeFingerprint)
        throw Object.assign(new Error("Review and approve the exact owner notification along with this client invitation."), { status: 400 });
      if (process.env.VERCEL_ENV !== "production" || !process.env.RESEND_API_KEY)
        throw Object.assign(new Error("Agreement email delivery is unavailable in this environment"), { status: 503 });
      if (params.kind !== "test") {
        const previous = check(await client.from("crm_events").select("id").eq("entity_id", a.id).eq("event", `${params.kind}_email_accepted`).limit(1));
        if (previous.length) throw Object.assign(new Error("This email was already accepted for delivery. Refresh the agreement record."), { status: 409 });
      }
      if (signedNotice) {
        const existingNotice = check(await client.from("crm_events").select("id,details").eq("entity", "agreement").eq("entity_id", a.id).eq("event", "signed_notice_approved").limit(1));
        if (!existingNotice.length) await audit(client, "agreement", a.id, "signed_notice_approved", actor.id, { fingerprint: signedNoticeFingerprint, from: signedNotice.from, to: signedNotice.to, subject: signedNotice.subject });
        else if (existingNotice[0].details?.fingerprint !== signedNoticeFingerprint)
          throw Object.assign(new Error("The owner notification changed. Refresh and review before sending."), { status: 409 });
      }
      let sent;
      try { sent = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", ...(params.kind === "test" ? {} : { "Idempotency-Key": `agreement-${params.kind}-${a.id}-${fingerprint}` }) },
        body: JSON.stringify({ ...draft, ...(draft.bcc.length ? {} : { bcc: undefined }) }),
      }); } catch {
        await audit(client, "agreement", a.id, `${params.kind}_email_failed`, actor.id, { to: draft.to, subject: draft.subject });
        throw Object.assign(new Error("Email provider could not be reached. Please retry."), { status: 502 });
      }
      const result = await sent.json().catch(() => ({}));
      if (!sent.ok || !result.id) {
        await audit(client, "agreement", a.id, `${params.kind}_email_failed`, actor.id, { to: draft.to, subject: draft.subject, provider_status: sent.status });
        throw Object.assign(new Error("Email provider did not accept this email. Check the draft and retry."), { status: 502 });
      }
      try {
        await audit(client, "agreement", a.id, `${params.kind}_email_accepted`, actor.id, {
          provider_id: result.id, to: draft.to, bcc: draft.bcc,
        });
      } catch (error) {
        console.error("Agreement email accepted but audit failed", result.id, error);
      }
      return res.status(200).json({ accepted: true, provider_id: result.id });
    }
    if (action === "revoke") {
      const id = z.string().uuid().parse(input.id);
      check(
        await client
          .from("crm_agreements")
          .update({ status: "revoked", token_hash: null })
          .eq("id", id)
          .in("status", ["draft", "issued"])
          .select("id")
          .single(),
      );
      await audit(client, "agreement", id, "revoked", actor.id);
      return res.status(200).json({ ok: true });
    }

    if (action === "payment") {
      const p = z
        .object({
          contact_id: z.string().uuid(),
          job_id: z.string().uuid(),
          amount_cents: z.number().int().positive(),
          label: z.string().trim().min(1).max(200),
          reference: z.string().max(300),
          paid_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        })
        .parse(input);
      check(
        await client
          .from("crm_jobs")
          .select("id")
          .eq("id", p.job_id)
          .eq("contact_id", p.contact_id)
          .single(),
      );
      const record = check(
        await client.from("crm_payments").insert(p).select().single(),
      );
      await audit(client, "payment", record.id, "manually_recorded", actor.id);
      return res.status(200).json(record);
    }
    return res.status(404).json({ error: "Action not found" });
  } catch (e) {
    return fail(res, e);
  }
}
