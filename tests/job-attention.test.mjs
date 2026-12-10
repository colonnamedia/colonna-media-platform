import test from "node:test";
import assert from "node:assert/strict";
import { jobAttention } from "../lib/crm/attention.js";

const job = { id: "job", contact_id: "bud", title: "Social media management", mode: "recurring", status: "active", start_date: "2026-11-16" };
const contact = { id: "bud", name: "Bud Lateef", business: "MASRATH Magazine" };
const link = { id: "stripe", job_id: "job", contact_id: "bud", active: true };
const old = { id: "old", job_id: "job", status: "draft", created_at: "2026-11-17", terms_reviewed: false, billing_link_id: null };
const draft = { id: "new", job_id: "job", status: "draft", created_at: "2026-12-05", terms_reviewed: false, billing_link_id: "stripe" };
const data = { jobs: [job], contacts: [contact], agreements: [old, draft], billing_links: [link], agreement_events: [], billing_events: [], payments: [] };

test("MASRATH action follows the latest attached draft, not older duplicate drafts", () => {
  const result = jobAttention(data, "2026-12-06");
  assert.equal(result.needsAction.length, 1);
  assert.equal(result.needsAction[0].agreement.id, "new");
  assert.equal(result.needsAction[0].title, "Review agreement, then send");
  assert.equal(result.needsAction[0].contact.business, "MASRATH Magazine");
});

test("invitation moves from action to waiting only when client delivery is recorded", () => {
  const issued = { ...draft, status: "issued", terms_reviewed: true };
  const pending = jobAttention({ ...data, agreements: [issued] }, "2026-12-06");
  assert.equal(pending.needsAction[0].kind, "send-invitation");
  const delivered = jobAttention({ ...data, agreements: [issued], agreement_events: [{ entity_id: "new", event: "client_email_accepted" }] }, "2026-12-06");
  assert.equal(delivered.needsAction.length, 0);
  assert.equal(delivered.waiting[0].kind, "await-signature");
});

test("unsigned agreement needs owner review three New York calendar days after the invitation", () => {
  const issued = { ...draft, status: "issued", terms_reviewed: true };
  const event = { entity_id: "new", event: "client_email_accepted", created_at: "2026-12-06T22:48:34Z" };
  const sent = { ...data, agreements: [issued], agreement_events: [event] };
  assert.equal(jobAttention(sent, "2026-12-08").waiting[0].kind, "await-signature");
  const due = jobAttention(sent, "2026-12-09");
  assert.equal(due.waiting.length, 0);
  assert.equal(due.needsAction[0].kind, "unsigned-agreement-follow-up");
  assert.match(due.needsAction[0].detail, /does not send an email/);
  assert.equal(jobAttention({ ...sent, agreements: [{ ...issued, status: "signed" }] }, "2026-12-10").needsAction[0].kind, "verify-payment");
});

test("an invitation without a recorded send time does not invent a follow-up deadline", () => {
  const issued = { ...draft, status: "issued", terms_reviewed: true };
  const result = jobAttention({ ...data, agreements: [issued], agreement_events: [{ entity_id: "new", event: "client_email_accepted" }] }, "2026-12-10");
  assert.equal(result.needsAction.length, 0);
  assert.equal(result.waiting[0].kind, "await-signature");
});

test("signed agreements prompt payment verification without claiming an unpaid charge", () => {
  const signed = jobAttention({ ...data, agreements: [{ ...draft, status: "signed" }] }, "2026-12-06");
  assert.equal(signed.needsAction[0].kind, "verify-payment");
  assert.match(signed.needsAction[0].detail, /verify Stripe/);
  const recorded = jobAttention({ ...data, agreements: [{ ...draft, status: "signed" }], payments: [{ job_id: "job" }] }, "2026-12-06");
  assert.equal(recorded.needsAction.length, 0);
});

test("unlinked job and completed job do not create speculative tasks", () => {
  assert.equal(jobAttention({ ...data, agreements: [], billing_links: [] }, "2026-12-06").needsAction.length, 0);
  assert.equal(jobAttention({ ...data, jobs: [{ ...job, status: "completed" }] }, "2026-12-06").needsAction.length, 0);
});
