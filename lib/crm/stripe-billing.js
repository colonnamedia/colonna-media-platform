import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyStripeEvent(payload, signature, secret, now = Date.now()) {
  const timestamp = /^t=(\d+)(?:,|$)/.exec(signature)?.[1];
  const candidates = signature.match(/(?:^|,)v1=([a-f0-9]{64})(?=,|$)/g)?.map((part) => part.slice(part.indexOf("v1=") + 3)) || [];
  if (!timestamp || !candidates.length || !/^whsec_\S+$/.test(secret) ||
      Math.abs(now / 1000 - Number(timestamp)) > 300) throw Error("Invalid Stripe signature");
  const expected = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest();
  if (!candidates.some((hex) => timingSafeEqual(Buffer.from(hex, "hex"), expected))) throw Error("Invalid Stripe signature");
  const event = JSON.parse(payload);
  if (!/^evt_[A-Za-z0-9]+$/.test(event.id || "") || !event.data?.object) throw Error("Invalid Stripe event");
  return event;
}

export function stripeId(value, prefix) {
  const id = typeof value === "string" ? value : value?.id;
  return typeof id === "string" && id.startsWith(`${prefix}_`) ? id : "";
}

export function invoiceSubscription(invoice) {
  return stripeId(invoice.subscription, "sub") ||
    stripeId(invoice.parent?.subscription_details?.subscription, "sub");
}

export function transactionFor(link, sourceType, sourceId, amount, currency, customer, subscription, at, account) {
  if (!link.job_id || !Number.isSafeInteger(amount) || amount <= 0 || !/^[a-z]{3}$/.test(currency || "") ||
      !stripeId(customer, "cus") || !Number.isFinite(at)) return null;
  return {
    stripe_account_id: account, source_type: sourceType, source_id: sourceId,
    billing_link_id: link.id, contact_id: link.contact_id, job_id: link.job_id,
    stripe_customer_id: stripeId(customer, "cus"), subscription_id: stripeId(subscription, "sub") || null,
    amount_cents: amount, currency, occurred_at: new Date(at * 1000).toISOString(),
  };
}
