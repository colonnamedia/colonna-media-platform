import {
  contactSchema,
  jobSchema,
  isActiveJob,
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
} from "../lib/crm/server.js";
import { linksSchema } from "../lib/site/links-schema.js";
import { DEFAULT_LINKS } from "../lib/site/links-content.js";
import { z } from "zod";
import { FOLLOWUP_TEMPLATES } from "../lib/crm/followup-content.js";
import { followupMail, followupFingerprint } from "../lib/crm/followup-mail.js";
import { billingMail, billingFingerprint } from "../lib/crm/billing-mail.js";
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
      const [contacts, jobs, agreements, inquiries, payments, billingLinks, billingEvents, followupEvents] =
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
              "id,contact_id,job_id,title,status,created_at,signed_at,expires_at,pdf_path,snapshot,terms_reviewed",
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
          client.from("crm_events").select("entity_id,event,created_at,details").eq("entity", "contact").in("event", ["billing_test_email_accepted", "billing_email_accepted"]).order("created_at", { ascending: false }).limit(5000),
          client.from("crm_events").select("entity_id,event,created_at,details").eq("entity", "contact").in("event", ["followup_test_email_accepted", "followup_email_accepted"]).order("created_at", { ascending: false }).limit(5000),
        ]);
      return res.status(200).json({
        contacts: check(contacts),
        jobs: check(jobs),
        agreements: check(agreements),
        inquiries: check(inquiries),
        payments: check(payments),
        billing_links: check(billingLinks),
        billing_events: check(billingEvents),
        followup_events: check(followupEvents),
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
      const sent = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `billing-${link.id}-${params.kind}-${fingerprint}` },
        body: JSON.stringify({ ...draft, ...(draft.bcc.length ? {} : { bcc: undefined }) }),
      });
      const result = await sent.json().catch(() => ({}));
      if (!sent.ok || !result.id) throw Object.assign(new Error("Email provider did not accept this email. Check the draft and retry."), { status: 502 });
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
      const sent = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", ...(params.kind === "client" ? { "Idempotency-Key": `followup-${contact.id}-${params.service}-${fingerprint}` } : {}) },
        body: JSON.stringify({ ...draft, ...(draft.bcc.length ? {} : { bcc: undefined }) }),
      });
      const result = await sent.json().catch(() => ({}));
      if (!sent.ok || !result.id) throw Object.assign(new Error("Email provider did not accept this follow-up. Check the draft and retry."), { status: 502 });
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
