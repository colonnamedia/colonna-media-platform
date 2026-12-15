import test from "node:test";
import assert from "node:assert/strict";
import cancelPlan from "../api/cancel-plan.js";
import crm from "../api/crm.js";
import { leadDatabase, configureLeadTests, invoke, TOKEN } from "./helpers/lead-database.mjs";

test("public cancellation creates an owner-only review record and never changes billing", async () => {
  const database = await leadDatabase();
  configureLeadTests();
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = database.fetch;
  try {
    const account = await database.database.query("insert into public.crm_contacts(name,email,business,kind,stage) values ('Bud','bud@example.com','MASRATH Magazine','client','won') returning id");
    const request = { name: "Bud", email: "BUD@example.com", business: "MASRATH Magazine", service: "Social media", details: "Please cancel" };
    const submitted = await invoke(cancelPlan, { body: request });
    assert.equal(submitted.status, 200);
    assert.deepEqual(submitted.payload, { received: true });
    const denied = await invoke(crm, { method: "GET", query: { action: "list" } });
    assert.equal(denied.status, 401);
    const owner = { authorization: `Bearer ${TOKEN("aal2")}` };
    const listed = await invoke(crm, { method: "GET", query: { action: "list" }, headers: owner });
    assert.equal(listed.status, 200);
    assert.equal(listed.payload.cancellation_requests[0].contact_id, account.rows[0].id);
    assert.equal(listed.payload.cancellation_requests[0].status, "pending");
    assert.equal(database.state.externalRequests.length, 0);
    const review = await invoke(crm, { query: { action: "cancellation-review" }, headers: owner, body: { id: listed.payload.cancellation_requests[0].id, status: "reviewing", owner_note: "Verify agreement and next renewal" } });
    assert.equal(review.status, 200);
    const count = await database.database.query("select count(*)::int as total from public.crm_cancellation_requests");
    assert.equal(count.rows[0].total, 1);
  } finally {
    globalThis.fetch = fetchBefore;
    await database.close();
  }
});
