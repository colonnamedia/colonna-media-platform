import { db, headers } from "../lib/crm/server.js";
import { verifyStripeEvent, stripeId, invoiceSubscription, transactionFor } from "../lib/crm/stripe-billing.js";

export const config = { api: { bodyParser: false } };

async function rawBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > 256000) throw Error("Payload too large");
    chunks.push(bytes);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function checked(result) {
  if (result.error) throw result.error;
  return result.data;
}

async function storeInvoice(client, invoice, account, eventTime) {
  if (invoice.status !== "paid" || !/^in_[A-Za-z0-9]+$/.test(invoice.id || "")) return;
  const subscription = invoiceSubscription(invoice);
  const customer = stripeId(invoice.customer, "cus");
  const amount = invoice.amount_paid;
  const currency = invoice.currency;
  if (!subscription || !customer || !Number.isSafeInteger(amount) || amount <= 0 || !/^[a-z]{3}$/.test(currency || "")) return;
  const pending = { invoice_id: invoice.id, stripe_account_id: account, subscription_id: subscription,
    stripe_customer_id: customer, amount_cents: amount, currency,
    occurred_at: new Date((invoice.status_transitions?.paid_at || eventTime) * 1000).toISOString() };
  checked(await client.from("crm_stripe_pending_invoices").upsert(pending, { onConflict: "invoice_id" }));
  await reconcile(client, account, subscription);
}

async function reconcile(client, account, subscription) {
  const checkout = checked(await client.from("crm_stripe_checkouts").select("billing_link_id,stripe_customer_id")
    .eq("stripe_account_id", account).eq("subscription_id", subscription).maybeSingle());
  if (!checkout) return;
  const link = checked(await client.from("crm_billing_links").select("id,contact_id,job_id,interval")
    .eq("id", checkout.billing_link_id).maybeSingle());
  if (!link || link.interval !== "monthly") return;
  const invoices = checked(await client.from("crm_stripe_pending_invoices").select("*")
    .eq("stripe_account_id", account).eq("subscription_id", subscription));
  for (const invoice of invoices) {
    if (invoice.stripe_customer_id !== checkout.stripe_customer_id) continue;
    const payment = transactionFor(link, "invoice", invoice.invoice_id, invoice.amount_cents, invoice.currency,
      invoice.stripe_customer_id, subscription, Date.parse(invoice.occurred_at) / 1000, account);
    if (payment) checked(await client.from("crm_stripe_transactions").upsert(payment,
      { onConflict: "stripe_account_id,source_type,source_id", ignoreDuplicates: true }));
  }
}

async function storeCheckout(client, session, account, eventTime) {
  const linkId = stripeId(session.payment_link, "plink");
  const customer = stripeId(session.customer, "cus");
  if (!linkId || !customer || !/^cs_[A-Za-z0-9_]+$/.test(session.id || "")) return;
  const link = checked(await client.from("crm_billing_links").select("id,contact_id,job_id,interval")
    .eq("stripe_link_id", linkId).maybeSingle());
  if (!link?.job_id) return; // Never attach a checkout by matching customer email.
  if (session.mode === "subscription") {
    const subscription = stripeId(session.subscription, "sub");
    if (link.interval !== "monthly" || !subscription) return;
    checked(await client.from("crm_stripe_checkouts").upsert({
      session_id: session.id, stripe_account_id: account, billing_link_id: link.id,
      stripe_customer_id: customer, subscription_id: subscription,
    }, { onConflict: "session_id", ignoreDuplicates: true }));
    await reconcile(client, account, subscription);
  } else if (session.mode === "payment" && link.interval === "one-time" && session.payment_status === "paid") {
    const payment = transactionFor(link, "checkout", session.id, session.amount_total, session.currency,
      customer, null, eventTime, account);
    if (payment) checked(await client.from("crm_stripe_transactions").upsert(payment,
      { onConflict: "stripe_account_id,source_type,source_id", ignoreDuplicates: true }));
  }
}

export default async function handler(req, res) {
  headers(res);
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const account = process.env.CRM_STRIPE_ACCOUNT_ID;
  if (!process.env.CRM_STRIPE_WEBHOOK_SECRET || !/^acct_[A-Za-z0-9]+$/.test(account || ""))
    return res.status(503).json({ error: "Webhook unavailable" });
  let event;
  try {
    event = verifyStripeEvent(await rawBody(req), String(req.headers["stripe-signature"] || ""), process.env.CRM_STRIPE_WEBHOOK_SECRET);
  } catch {
    return res.status(400).json({ error: "Invalid webhook" });
  }
  if (!event.livemode || (event.account && event.account !== account)) return res.status(200).json({ ok: true });
  try {
    const client = db();
    if (["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type))
      await storeCheckout(client, event.data.object, account, event.created);
    else if (event.type === "invoice.paid") await storeInvoice(client, event.data.object, account, event.created);
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Stripe billing history persistence failed", error?.code || "unknown");
    return res.status(503).json({ error: "Temporarily unavailable" });
  }
}
