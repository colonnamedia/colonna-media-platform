import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Readable } from "node:stream";
import { emailDelivery, outgoingEmailEvents, activeDeliveryIssues } from "../lib/crm/email-delivery.js";

test("delivery status follows the client's recipient event, not the owner's Bcc event", () => {
  const sent = { entity_id: "a", event: "client_email_accepted", created_at: "2026-12-06T22:48:34Z", details: { provider_id: "p", to: ["bud@example.test"], bcc: ["owner@example.test"] } };
  const events = [
    { provider_id: "p", recipient: "owner@example.test", event: "email.delivered", occurred_at: "2026-12-06T22:48:40Z" },
    { provider_id: "p", recipient: "bud@example.test", event: "email.bounced", occurred_at: "2026-12-06T22:48:50Z", reason: "Recipient rejected" },
  ];
  assert.equal(emailDelivery(sent, events).status, "bounced");
  assert.equal(emailDelivery(sent, events.slice(0, 1)).status, "accepted");
  const messages = outgoingEmailEvents({ agreement_events: [{ ...sent, event: "client_email_failed", created_at: "2026-12-06T22:47:00Z" }, sent], delivery_events: events });
  assert.equal(activeDeliveryIssues(messages).length, 1);
  assert.equal(activeDeliveryIssues(messages)[0].delivery.status, "bounced");
  assert.equal(activeDeliveryIssues(outgoingEmailEvents({ agreement_events: [sent], delivery_events: [{ ...events[1], event: "email.delivered" }] })).length, 0);
});

test("signed Resend webhook is persisted once; unsigned payload cannot forge delivery", async () => {
  const { leadDatabase, configureLeadTests } = await import("./helpers/lead-database.mjs");
  const { default: webhook } = await import("../api/resend-webhook.js");
  configureLeadTests();
  const database = await leadDatabase();
  const oldFetch = globalThis.fetch;
  const oldSecret = process.env.RESEND_WEBHOOK_SECRET;
  const secret = "whsec_" + Buffer.from("some webhook signing secret with sufficient entropy").toString("base64");
  process.env.RESEND_WEBHOOK_SECRET = secret;
  globalThis.fetch = database.fetch;
  const event = { type: "email.bounced", created_at: new Date().toISOString(), data: { email_id: "01a24d8b-7430-710f-a89b-a8d642266b66", to: ["bud@example.test"], bounce: { message: "Mailbox unavailable" } } };
  const payload = JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const id = "msg_" + Date.now();
  const signature = createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`${id}.${timestamp}.${payload}`).digest("base64");
  async function call(sig) {
    const req = Object.assign(Readable.from([payload]), { method: "POST", headers: { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": sig } });
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await webhook(req, res);
    return res;
  }
  try {
    assert.equal((await call("v1,invalid")).code, 400);
    const valid = await call(`v1,${signature}`);
    assert.equal(valid.code, 200, JSON.stringify(valid.body));
    assert.equal((await call(`v1,${signature}`)).code, 200);
    const rows = await database.database.query("select * from public.crm_email_delivery_events");
    assert.equal(rows.rows.length, 1);
    assert.equal(rows.rows[0].recipient, "bud@example.test");
    assert.equal(rows.rows[0].event, "email.bounced");
  } finally {
    globalThis.fetch = oldFetch;
    process.env.RESEND_WEBHOOK_SECRET = oldSecret;
    await database.close();
  }
});
