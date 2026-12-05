import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import crm from "../api/crm.js";
import {
  leadDatabase,
  configureLeadTests,
  invoke,
  TOKEN,
} from "./helpers/lead-database.mjs";

test("retired signing routes and mutations are unavailable; CRM and saved records remain readable", async () => {
  for (const file of ["api/sign.js", "sign.html", "sign-test.html"])
    await assert.rejects(fs.access(file), { code: "ENOENT" });

  const db = await leadDatabase();
  configureLeadTests();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = db.fetch;
  try {
    const headers = { authorization: "Bearer " + TOKEN("aal2") };
    const list = await invoke(crm, { method: "GET", query: { action: "list" }, headers });
    assert.equal(list.status, 200);
    assert(Array.isArray(list.payload.contacts));
    assert(Array.isArray(list.payload.agreements));
    assert(Array.isArray(list.payload.followup_events));
    for (const action of ["agreement", "agreement-review", "issue", "mail-preview", "mail-send", "revoke", "template"]) {
      const response = await invoke(crm, { query: { action }, body: {}, headers });
      assert.equal(response.status, 404, action);
    }
    assert.equal(db.state.externalRequests.length, 0);
  } finally {
    globalThis.fetch = oldFetch;
    await db.close();
  }
});
