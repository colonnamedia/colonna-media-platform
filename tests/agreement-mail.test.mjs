import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { agreementMail, mailFingerprint, AGREEMENT_FROM } from "../lib/crm/agreement-mail.js";
import { createTestSigningToken, verifyTestSigningToken } from "../lib/crm/test-signing.js";
const token = "A".repeat(43);
const a = {
  id: "a7fbdb97-3fc6-45eb-8984-a32f476c674e",
  signed_at: "2026-11-17T13:00:00Z",
  snapshot: {
    title: "Social media agreement",
    client: { name: "Bud Client", business: "Example Magazine", email: "bud@example.test" },
    agreement_date: "2026-11-17", services: ["Social media management"],
    total_cents: 50000, payments: [{ label: "Setup", amount_cents: 50000, due: "Before work" }],
    job: { mode: "recurring", monthly_cents: 42500 },
    terms: "This is the complete specific agreement. <No HTML execution>.",
  },
};
test("agreement mail drafts distinguish owner test, client with owner copy, and signed notice", () => {
  process.env.CRM_SUPABASE_SECRET_KEY = "local-test-secret";
  const testToken = createTestSigningToken(a.id);
  const testMail = agreementMail(a, "test", `https://www.colonnamedia.com/sign-test#${testToken}`);
  assert.equal(testMail.from, AGREEMENT_FROM);
  assert.deepEqual(testMail.to, ["colonnamedia@gmail.com"]);
  assert.deepEqual(testMail.bcc, []);
  assert.match(testMail.subject, /^TEST/);
  assert.doesNotMatch(testMail.text, /sign#[A-Za-z0-9_-]{43}/);
  assert.match(testMail.text, new RegExp(`sign-test#${a.id}`));
  assert.equal(verifyTestSigningToken(testToken), a.id);
  assert.throws(() => verifyTestSigningToken(testToken.slice(0, -1) + (testToken.endsWith("A") ? "B" : "A")));
  assert.match(testMail.text, /\$425\.00 per month/);
  assert.match(testMail.text, /complete specific agreement/);
  assert.doesNotMatch(testMail.html, /<No HTML execution>/);
  const client = agreementMail(a, "client", `https://www.colonnamedia.com/sign#${token}`, "https://buy.stripe.com/example");
  assert.deepEqual(client.to, ["bud@example.test"]);
  assert.deepEqual(client.bcc, ["colonnamedia@gmail.com"]);
  assert.match(client.text, new RegExp(`sign#${token}`));
  assert.match(client.text, /https:\/\/buy\.stripe\.com\/example/);
  assert.match(client.html, /href="https:\/\/buy\.stripe\.com\/example"/);
  assert.match(client.text, /complete specific agreement/);
  assert.notEqual(mailFingerprint(client), mailFingerprint({ ...client, to: ["elsewhere@example.test"] }));
  assert.throws(() => agreementMail(a, "client", "https://example.test/sign#" + token));
  assert.throws(() => agreementMail(a, "client", `https://www.colonnamedia.com/sign#${token}`));
  const signed = agreementMail(a, "signed");
  assert.deepEqual(signed.to, ["colonnamedia@gmail.com"]);
  assert.match(signed.text, /stored privately in the client's profile/);
  assert.doesNotMatch(signed.text, /sign#/);
});

test("owner-reviewed test and client emails require AAL2, exact draft approval and production delivery", async () => {
  const { leadDatabase, configureLeadTests, invoke, TOKEN, OWNER_ID } = await import("./helpers/lead-database.mjs");
  const { default: crm } = await import("../api/crm.js");
  const { hashToken } = await import("../lib/crm/server.js");
  configureLeadTests();
  const db = await leadDatabase();
  const originalFetch = globalThis.fetch;
  const oldVercelEnv = process.env.VERCEL_ENV;
  const sent = [];
  const liveToken = "B".repeat(43);
  try {
    await db.database.exec("drop trigger crm_agreement_guard on public.crm_agreements");
    await db.database.query("insert into public.crm_contacts(id,name,email,business,kind,stage) values($1,'Bud Client','bud@example.test','Example Magazine','client','won')", [OWNER_ID]);
    await db.database.query("insert into public.crm_jobs(id,contact_id,title,services,mode,status,start_date,end_date,scope,monthly_cents) values($1,$1,'Social media','[\"social-media\"]','recurring','planned','2026-11-17','','Eight posts.',42500)", [OWNER_ID]);
    await db.database.query("insert into public.crm_agreements(id,contact_id,job_id,title,agreement_date,total_cents,payments,terms,snapshot,status) values($1,$1,$1,$2,'2026-11-17',50000,$3,$4,$5,'draft')", [OWNER_ID, a.snapshot.title, JSON.stringify(a.snapshot.payments), a.snapshot.terms, JSON.stringify(a.snapshot)]);
    const checkout = await db.database.query("insert into public.crm_billing_links(contact_id,job_id,stripe_link_id,url,label,amount_cents,interval) values($1,$1,'plink_TEST3','https://buy.stripe.com/example','Social media',42500,'monthly') returning id", [OWNER_ID]);
    await db.database.query("update public.crm_agreements set billing_link_id=$2 where id=$1", [OWNER_ID, checkout.rows[0].id]);
    globalThis.fetch = async (url, options) => {
      if (String(url) === "https://api.resend.com/emails") {
        const message = JSON.parse(options.body);
        sent.push(message);
        return new Response(JSON.stringify({ id: "email-" + sent.length }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return db.fetch(url, options);
    };
    const auth = { authorization: "Bearer " + TOKEN("aal2") };
    let response = await invoke(crm, { query: { action: "mail-preview" }, body: { id: OWNER_ID, kind: "test" }, headers: { authorization: "Bearer " + TOKEN("aal1") } });
    assert.equal(response.status, 403);
    response = await invoke(crm, { query: { action: "mail-preview" }, body: { id: OWNER_ID, kind: "test" }, headers: auth });
    assert.equal(response.status, 200);
    assert.deepEqual(response.payload.draft.to, ["colonnamedia@gmail.com"]);
    assert.equal(sent.length, 0);
    const preview = response.payload;
    response = await invoke(crm, { query: { action: "mail-send" }, body: { id: OWNER_ID, kind: "test", token: preview.test_token, approved: true, fingerprint: "0".repeat(64) }, headers: auth });
    assert.equal(response.status, 400);
    process.env.VERCEL_ENV = "preview";
    response = await invoke(crm, { query: { action: "mail-send" }, body: { id: OWNER_ID, kind: "test", token: preview.test_token, approved: true, fingerprint: preview.fingerprint }, headers: auth });
    assert.equal(response.status, 503);
    assert.equal(sent.length, 0);
    process.env.VERCEL_ENV = "production";
    response = await invoke(crm, { query: { action: "mail-send" }, body: { id: OWNER_ID, kind: "test", token: preview.test_token, approved: true, fingerprint: preview.fingerprint }, headers: auth });
    assert.equal(response.status, 200);
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].to, ["colonnamedia@gmail.com"]);
    await db.database.query("update public.crm_agreements set status='issued',token_hash=$2,expires_at=now()+interval '30 days' where id=$1", [OWNER_ID, hashToken(liveToken)]);
    response = await invoke(crm, { query: { action: "mail-preview" }, body: { id: OWNER_ID, kind: "client", token: liveToken }, headers: auth });
    assert.equal(response.status, 200);
    const clientPreview = response.payload;
    assert.match(clientPreview.draft.text, /https:\/\/buy\.stripe\.com\/example/);
    assert.deepEqual(clientPreview.draft.bcc, ["colonnamedia@gmail.com"]);
    assert.deepEqual(clientPreview.signed_notice.to, ["colonnamedia@gmail.com"]);
    assert.equal(sent.length, 1);
    response = await invoke(crm, { query: { action: "mail-send" }, body: { id: OWNER_ID, kind: "client", token: liveToken, approved: true, fingerprint: clientPreview.fingerprint }, headers: auth });
    assert.equal(response.status, 400);
    assert.equal(sent.length, 1);
    response = await invoke(crm, { query: { action: "mail-send" }, body: { id: OWNER_ID, kind: "client", token: liveToken, approved: true, fingerprint: clientPreview.fingerprint, signed_notice_fingerprint: clientPreview.signed_notice_fingerprint }, headers: auth });
    assert.equal(response.status, 200);
    assert.deepEqual(sent[1].to, ["bud@example.test"]);
    assert.deepEqual(sent[1].bcc, ["colonnamedia@gmail.com"]);
    response = await invoke(crm, { query: { action: "mail-send" }, body: { id: OWNER_ID, kind: "client", token: liveToken, approved: true, fingerprint: clientPreview.fingerprint, signed_notice_fingerprint: clientPreview.signed_notice_fingerprint }, headers: auth });
    assert.equal(response.status, 409);
    assert.equal(sent.length, 2);
    await db.database.query("update public.crm_agreements set status='signed',signed_at=now(),pdf_path=$2 where id=$1", [OWNER_ID, `${OWNER_ID}/signed.pdf`]);
    response = await invoke(crm, { query: { action: "mail-preview" }, body: { id: OWNER_ID, kind: "signed" }, headers: auth });
    assert.equal(response.status, 200);
    const signedPreview = response.payload;
    assert.deepEqual(signedPreview.draft.to, ["colonnamedia@gmail.com"]);
    response = await invoke(crm, { query: { action: "mail-send" }, body: { id: OWNER_ID, kind: "signed", approved: true, fingerprint: signedPreview.fingerprint }, headers: auth });
    assert.equal(response.status, 200);
    assert.equal(sent.length, 3);
    assert.equal(sent[2].bcc, undefined);
    const events = await db.database.query("select event from public.crm_events where entity_id=$1", [OWNER_ID]);
    assert(events.rows.some((e) => e.event === "client_email_accepted"));
    assert(events.rows.some((e) => e.event === "signed_notice_approved"));
    assert(events.rows.some((e) => e.event === "signed_email_accepted"));
  } finally {
    globalThis.fetch = originalFetch;
    process.env.VERCEL_ENV = oldVercelEnv;
    await db.close();
  }
});

test("private test link opens and completes a practice signature without changing the client agreement", async () => {
  const { leadDatabase, configureLeadTests, invoke, OWNER_ID } = await import("./helpers/lead-database.mjs");
  const { default: sign } = await import("../api/sign.js");
  const { PNG } = createRequire(import.meta.url)("pngjs");
  configureLeadTests();
  const db = await leadDatabase();
  const originalFetch = globalThis.fetch;
  try {
    await db.database.exec("drop trigger crm_agreement_guard on public.crm_agreements");
    await db.database.query("insert into public.crm_contacts(id,name,email,business,kind,stage) values($1,'Bud Client','bud@example.test','Example Magazine','client','won')", [OWNER_ID]);
    await db.database.query("insert into public.crm_jobs(id,contact_id,title,services,mode,status,start_date,end_date,scope,monthly_cents) values($1,$1,'Social media','[\"social-media\"]','recurring','planned','2026-11-17','','Eight posts.',42500)", [OWNER_ID]);
    await db.database.query("insert into public.crm_agreements(id,contact_id,job_id,title,agreement_date,total_cents,payments,terms,snapshot,snapshot_hash,status) values($1,$1,$1,$2,'2026-11-17',50000,$3,$4,$5,$6,'draft')", [OWNER_ID, a.snapshot.title, JSON.stringify(a.snapshot.payments), a.snapshot.terms, JSON.stringify(a.snapshot), "hash-for-test"]);
    globalThis.fetch = db.fetch;
    const token = createTestSigningToken(OWNER_ID);
    let response = await invoke(sign, { method: "GET", query: { test: "1" }, headers: { "x-signing-token": token } });
    assert.equal(response.status, 200);
    assert.equal(response.payload.test, true);
    response = await invoke(sign, { method: "GET", query: { test: "1" }, headers: { "x-signing-token": token.slice(0, -1) + (token.endsWith("A") ? "B" : "A") } });
    assert.equal(response.status, 404);
    const png = new PNG({ width: 120, height: 40 });
    for (let y = 0; y < 40; y++) for (let x = 0; x < 120; x++) {
      const i = (y * 120 + x) * 4;
      png.data[i] = 255; png.data[i + 1] = 255; png.data[i + 2] = 255; png.data[i + 3] = 255;
      if (y > 10 && y < 20 && x > 10 && x < 100) png.data[i] = 0;
    }
    response = await invoke(sign, { query: { test: "1" }, headers: { "x-signing-token": token }, body: { name: "Anthony Test", consent: true, signature: `data:image/png;base64,${PNG.sync.write(png).toString("base64")}` } });
    assert.equal(response.status, 200);
    assert.equal(response.headers["Content-Type"], "application/pdf");
    assert.equal(response.payload.subarray(0, 4).toString(), "%PDF");
    const saved = await db.database.query("select status,signed_at,signer_name,pdf_path from public.crm_agreements where id=$1", [OWNER_ID]);
    assert.equal(saved.rows[0].status, "draft");
    assert.equal(saved.rows[0].signed_at, null);
    assert.equal(saved.rows[0].pdf_path, null);
  } finally {
    globalThis.fetch = originalFetch;
    await db.close();
  }
});

test("saved drafts can be confirmed, then opened for client email without a misleading placeholder error", async () => {
  const { leadDatabase, configureLeadTests, invoke, TOKEN, OWNER_ID } = await import("./helpers/lead-database.mjs");
  const { default: crm } = await import("../api/crm.js");
  configureLeadTests();
  const db = await leadDatabase();
  const originalFetch = globalThis.fetch;
  try {
    await db.database.exec("drop trigger crm_agreement_guard on public.crm_agreements");
    await db.database.query("insert into public.crm_contacts(id,name,email,business,kind,stage) values($1,'Bud Client','bud@example.test','Example Magazine','client','won')", [OWNER_ID]);
    await db.database.query("insert into public.crm_jobs(id,contact_id,title,services,mode,status,start_date,end_date,scope,monthly_cents) values($1,$1,'Social media','[\"social-media\"]','recurring','planned','2026-11-17','','Eight posts.',42500)", [OWNER_ID]);
    const checkout = await db.database.query("insert into public.crm_billing_links(contact_id,job_id,stripe_link_id,url,label,amount_cents,interval) values($1,$1,'plink_TEST1','https://buy.stripe.com/example','Social media',42500,'monthly') returning id", [OWNER_ID]);
    await db.database.query("insert into public.crm_agreements(id,contact_id,job_id,title,agreement_date,total_cents,payments,terms,snapshot,status,terms_reviewed) values($1,$1,$1,$2,'2026-11-17',50000,$3,$4,$5,'draft',false)", [OWNER_ID, a.snapshot.title, JSON.stringify(a.snapshot.payments), a.snapshot.terms, JSON.stringify(a.snapshot)]);
    await db.database.query("update public.crm_agreements set billing_link_id=$2 where id=$1", [OWNER_ID, checkout.rows[0].id]);
    globalThis.fetch = db.fetch;
    const auth = { authorization: "Bearer " + TOKEN("aal2") };
    let response = await invoke(crm, { query: { action: "issue" }, body: { id: OWNER_ID }, headers: auth });
    assert.equal(response.status, 400);
    assert.match(response.payload.error, /Review and confirm/);
    response = await invoke(crm, { query: { action: "agreement-review" }, body: { id: OWNER_ID }, headers: auth });
    assert.equal(response.status, 200);
    response = await invoke(crm, { query: { action: "issue" }, body: { id: OWNER_ID }, headers: auth });
    assert.equal(response.status, 200);
    const first = response.payload.url;
    response = await invoke(crm, { query: { action: "issue" }, body: { id: OWNER_ID }, headers: auth });
    assert.equal(response.status, 200);
    assert.notEqual(response.payload.url, first);
    const saved = await db.database.query("select status,terms_reviewed from public.crm_agreements where id=$1", [OWNER_ID]);
    assert.deepEqual(saved.rows[0], { status: "issued", terms_reviewed: true });
  } finally {
    globalThis.fetch = originalFetch;
    await db.close();
  }
});

test("client signs without admin login, signed PDF is stored, then Stripe checkout is offered", async () => {
  const { leadDatabase, configureLeadTests, invoke, OWNER_ID } = await import("./helpers/lead-database.mjs");
  const { default: sign } = await import("../api/sign.js");
  const { hashToken } = await import("../lib/crm/server.js");
  const { PNG } = createRequire(import.meta.url)("pngjs");
  configureLeadTests();
  const db = await leadDatabase();
  const originalFetch = globalThis.fetch;
  const token = "C".repeat(43);
  const uploaded = [];
  try {
    await db.database.exec("drop trigger crm_agreement_guard on public.crm_agreements");
    await db.database.query("insert into public.crm_contacts(id,name,email,business,kind,stage) values($1,'Bud Client','bud@example.test','Example Magazine','client','won')", [OWNER_ID]);
    await db.database.query("insert into public.crm_jobs(id,contact_id,title,services,mode,status,start_date,end_date,scope,monthly_cents) values($1,$1,'Social media','[\"social-media\"]','recurring','planned','2026-11-17','','Eight posts.',42500)", [OWNER_ID]);
    const link = await db.database.query("insert into public.crm_billing_links(contact_id,job_id,stripe_link_id,url,label,amount_cents,interval) values($1,$1,'plink_TEST2','https://buy.stripe.com/safetest','Social media',42500,'monthly') returning id", [OWNER_ID]);
    await db.database.query("insert into public.crm_agreements(id,contact_id,job_id,billing_link_id,title,agreement_date,total_cents,payments,terms,snapshot,snapshot_hash,status,terms_reviewed,token_hash,expires_at) values($1,$1,$1,$2,$3,'2026-11-17',50000,$4,$5,$6,'snapshot-hash','issued',true,$7,now()+interval '30 days')", [OWNER_ID, link.rows[0].id, a.snapshot.title, JSON.stringify(a.snapshot.payments), a.snapshot.terms, JSON.stringify(a.snapshot), hashToken(token)]);
    globalThis.fetch = async (url, options) => {
      const path = new URL(String(url)).pathname;
      if (path.startsWith("/storage/v1/object/crm-agreements/")) { uploaded.push(options.body); return new Response(JSON.stringify({ Key: path }), { status: 200, headers: { "Content-Type": "application/json" } }); }
      if (path === "/rest/v1/rpc/crm_finalize_signature") {
        const args = JSON.parse(options.body);
        await db.database.query("update public.crm_agreements set status='signed',signed_at=now(),pdf_path=$2,token_hash=null where id=$1 and token_hash=$3", [OWNER_ID, args.pdf, args.signing_token_hash]);
        return new Response("null", { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return db.fetch(url, options);
    };
    let response = await invoke(sign, { method: "GET", headers: { "x-signing-token": token } });
    assert.equal(response.status, 200);
    assert.equal(response.payload.test, false);
    assert.equal(response.payload.snapshot.client.email, "bud@example.test");
    assert.equal(response.payload.payment_url, undefined);
    const png = new PNG({ width: 120, height: 40 });
    for (let y = 0; y < 40; y++) for (let x = 0; x < 120; x++) { const i = (y * 120 + x) * 4; png.data[i] = y > 10 && y < 20 ? 0 : 255; png.data[i + 1] = 255; png.data[i + 2] = 255; png.data[i + 3] = 255; }
    const signature = `data:image/png;base64,${PNG.sync.write(png).toString("base64")}`;
    response = await invoke(sign, { headers: { "x-signing-token": token }, body: { name: "Bud Client", consent: true, signature } });
    assert.equal(response.status, 200);
    assert.equal(response.payload.subarray(0, 4).toString(), "%PDF");
    assert.equal(response.headers["X-Payment-URL"], "https://buy.stripe.com/safetest");
    assert.equal(uploaded.length, 1);
    const saved = await db.database.query("select status,pdf_path,token_hash from public.crm_agreements where id=$1", [OWNER_ID]);
    assert.equal(saved.rows[0].status, "signed");
    assert(saved.rows[0].pdf_path);
    assert.equal(saved.rows[0].token_hash, null);
    response = await invoke(sign, { method: "GET", headers: { "x-signing-token": token } });
    assert.equal(response.status, 404);
  } finally { globalThis.fetch = originalFetch; await db.close(); }
});

test("owner signed email is sent only after review and exact approval for this agreement", async () => {
  const { leadDatabase, configureLeadTests, invoke, TOKEN, OWNER_ID } = await import("./helpers/lead-database.mjs");
  const { default: crm } = await import("../api/crm.js");
  const { db } = await import("../lib/crm/server.js");
  const { sendApprovedSignedNotice } = await import("../lib/crm/signed-notice.js");
  configureLeadTests();
  const database = await leadDatabase();
  const originalFetch = globalThis.fetch;
  const originalEnv = process.env.VERCEL_ENV;
  const sent = [];
  try {
    await database.database.exec("drop trigger crm_agreement_guard on public.crm_agreements");
    await database.database.query("insert into public.crm_contacts(id,name,email,business,kind,stage) values($1,'Bud Client','bud@example.test','Example Magazine','client','won')", [OWNER_ID]);
    await database.database.query("insert into public.crm_jobs(id,contact_id,title,services,mode,status,start_date,end_date,scope,monthly_cents) values($1,$1,'Social media','[\"social-media\"]','recurring','planned','2026-11-17','','Eight posts.',42500)", [OWNER_ID]);
    await database.database.query("insert into public.crm_agreements(id,contact_id,job_id,title,agreement_date,total_cents,payments,terms,snapshot,status) values($1,$1,$1,$2,'2026-11-17',50000,$3,$4,$5,'issued')", [OWNER_ID, a.snapshot.title, JSON.stringify(a.snapshot.payments), a.snapshot.terms, JSON.stringify(a.snapshot)]);
    globalThis.fetch = database.fetch;
    const agreement = { ...a, id: OWNER_ID };
    const provider = async (_url, options) => { sent.push(JSON.parse(options.body)); return new Response(JSON.stringify({ id: "signed-email-id" }), { status: 200, headers: { "Content-Type": "application/json" } }); };
    process.env.VERCEL_ENV = "production";
    assert.equal(await sendApprovedSignedNotice(db(), agreement, provider), false);
    assert.equal(sent.length, 0);
    const auth = { authorization: "Bearer " + TOKEN("aal2") };
    let response = await invoke(crm, { query: { action: "signed-notice-preview" }, body: { id: OWNER_ID }, headers: { authorization: "Bearer " + TOKEN("aal1") } });
    assert.equal(response.status, 403);
    response = await invoke(crm, { query: { action: "signed-notice-preview" }, body: { id: OWNER_ID }, headers: auth });
    assert.equal(response.status, 200);
    assert.deepEqual(response.payload.draft.to, ["colonnamedia@gmail.com"]);
    const fingerprint = response.payload.fingerprint;
    response = await invoke(crm, { query: { action: "signed-notice-approve" }, body: { id: OWNER_ID, approved: true, fingerprint: "0".repeat(64) }, headers: auth });
    assert.equal(response.status, 400);
    assert.equal(sent.length, 0);
    response = await invoke(crm, { query: { action: "signed-notice-approve" }, body: { id: OWNER_ID, approved: true, fingerprint }, headers: auth });
    assert.equal(response.status, 200);
    assert.equal(sent.length, 0);
    assert.equal(await sendApprovedSignedNotice(db(), agreement, provider), true);
    assert.deepEqual(sent[0].to, ["colonnamedia@gmail.com"]);
    assert.equal(await sendApprovedSignedNotice(db(), agreement, provider), false);
    assert.equal(sent.length, 1);
  } finally { globalThis.fetch = originalFetch; process.env.VERCEL_ENV = originalEnv; await database.close(); }
});
