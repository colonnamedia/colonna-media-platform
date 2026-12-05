import test from "node:test";
import assert from "node:assert/strict";
import crm from "../api/crm.js";
import { billingMail } from "../lib/crm/billing-mail.js";
import { leadDatabase, configureLeadTests, invoke, TOKEN } from "./helpers/lead-database.mjs";

test("payment link is attached to a contact, previewed, and never sent without explicit approval", async () => {
  const db = await leadDatabase();
  configureLeadTests();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = db.fetch;
  try {
    const headers = { authorization: `Bearer ${TOKEN("aal2")}` };
    const contact = await db.database.query("insert into public.crm_contacts(name,email,business,kind,stage) values ('Bud Lateef','mbl@masrath.com','MASRATH Magazine','client','won') returning id");
    const contactId = contact.rows[0].id;
    const record = {
      contact_id: contactId, job_id: null, stripe_link_id: "plink_123ABC", stripe_customer_id: "cus_123ABC",
      url: "https://buy.stripe.com/secureexample", label: "Social media management", amount_cents: 42500, interval: "monthly",
    };
    const saved = await invoke(crm, { query: { action: "billing-link" }, body: record, headers });
    assert.equal(saved.status, 200);
    const list = await invoke(crm, { method: "GET", query: { action: "list" }, headers });
    assert.equal(list.payload.billing_links[0].stripe_link_id, record.stripe_link_id);
    const params = { billing_link_id: saved.payload.id, kind: "client" };
    const preview = await invoke(crm, { query: { action: "billing-preview" }, body: params, headers });
    assert.equal(preview.status, 200);
    assert.deepEqual(preview.payload.draft.to, ["mbl@masrath.com"]);
    assert.deepEqual(preview.payload.draft.bcc, ["colonnamedia@gmail.com"]);
    assert.match(preview.payload.draft.text, /\$425\.00 per month/);
    assert.match(preview.payload.draft.text, /https:\/\/buy\.stripe\.com\/secureexample/);
    const rejected = await invoke(crm, { query: { action: "billing-send" }, body: params, headers });
    assert.equal(rejected.status, 400);
    const spoofed = await invoke(crm, { query: { action: "billing-link" }, body: { ...record, stripe_link_id: "plink_OTHERS", url: "https://example.com/checkout" }, headers });
    assert.equal(spoofed.status, 400);
    assert.equal(db.state.externalRequests.length, 0);
  } finally {
    globalThis.fetch = oldFetch;
    await db.close();
  }
});

test("test email goes only to owner and includes the complete client context", () => {
  const draft = billingMail({ name: "Bud Lateef", email: "mbl@masrath.com", business: "MASRATH Magazine" }, { label: "Social media management", url: "https://buy.stripe.com/example", amount_cents: 42500, interval: "monthly" }, "test");
  assert.deepEqual(draft.to, ["colonnamedia@gmail.com"]);
  assert.deepEqual(draft.bcc, []);
  assert.match(draft.text, /No client email was sent/);
  assert.match(draft.html, /TEST ONLY/);
});
