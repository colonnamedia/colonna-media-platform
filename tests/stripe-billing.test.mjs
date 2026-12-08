import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyStripeEvent, invoiceSubscription, transactionFor } from "../lib/crm/stripe-billing.js";

test("Stripe signature verifies raw bytes, timestamp and event shape", () => {
  const now = Date.now();
  const t = Math.floor(now / 1000);
  const secret = "whsec_testing_only";
  const payload = JSON.stringify({ id: "evt_123", data: { object: { id: "in_123" } } });
  const signed = (p, time = t) => `t=${time},v1=${createHmac("sha256", secret).update(`${time}.${p}`).digest("hex")}`;
  assert.equal(verifyStripeEvent(payload, signed(payload), secret, now).id, "evt_123");
  assert.throws(() => verifyStripeEvent(payload + " ", signed(payload), secret, now));
  assert.throws(() => verifyStripeEvent(payload, signed(payload, t - 301), secret, now));
});

test("Invoices identify either Stripe subscription field and payments require a job", () => {
  assert.equal(invoiceSubscription({ parent: { subscription_details: { subscription: "sub_123" } } }), "sub_123");
  const link = { id: "link", contact_id: "contact", job_id: "job" };
  const row = transactionFor(link, "invoice", "in_123", 42500, "usd", "cus_123", "sub_123", 1790000000, "acct_123");
  assert.equal(row.job_id, "job");
  assert.equal(row.amount_cents, 42500);
  assert.equal(transactionFor({ ...link, job_id: null }, "invoice", "in_123", 42500, "usd", "cus_123", "sub_123", 1790000000, "acct_123"), null);
  assert.equal(transactionFor(link, "invoice", "in_123", 0, "usd", "cus_123", "sub_123", 1790000000, "acct_123"), null);
});
