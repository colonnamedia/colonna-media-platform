import test from "node:test";
import assert from "node:assert/strict";
import { captureLead } from "../lib/crm/server.js";
import { interestToken, verifyInterestToken, interestLink } from "../lib/lead/interest.js";
import { introOfferEmail } from "../lib/lead/intro-offer-email.js";
import leadHandler from "../api/send-email.js";
import { randomUUID } from "node:crypto";
import handler from "../api/google-ads-confirm.js";
import { leadDatabase, configureLeadTests, invoke, sampleLead } from "./helpers/lead-database.mjs";
test("personalized welcome, three confirmation paths, same CRM row, no outbound mail", async () => {
  const db = await leadDatabase();
  configureLeadTests();
  process.env.GOOGLE_ADS_CONFIRMATION_SECRET = "test-only-secret-for-confirmation-testing";
  const original = globalThis.fetch;
  globalThis.fetch = db.fetch;
  try {
    for (const details of [
      {method:"email",authorized:true},
      {method:"call",authorized:true,phone:"412-555-0100",preferredTime:"Tuesday afternoon ET"},
      {method:"form",authorized:true,services:"Home services",area:"Pittsburgh"}
    ]) {
      const row = await captureLead(sampleLead({name:"Joe Smith",business:"Joe Smith Test",form_id:"google-ads-offer-inquiry",website_url:"example.com"}),["google-ads"]);
      const token = interestToken(row.id);
      assert.equal(verifyInterestToken(token),row.id);
      assert.equal(verifyInterestToken(interestToken(row.id,0)),null);
      const url = interestLink(row.id);
      const mail = introOfferEmail({firstName:"Joe",business:"Joe Smith Test",confirmationUrl:url});
      assert(mail.html.includes(url));
      assert(mail.text.includes("Let’s Get Started"));
      const load = await invoke(handler,{body:{action:"load",token}});
      assert.equal(load.status,200);
      assert.equal(load.payload.name,"Joe Smith");
      assert.equal(load.payload.confirmed,false);
      const invalid = await invoke(handler,{body:{action:"confirm",token,details:{...details,authorized:false}}});
      assert.equal(invalid.status,400);
      const confirm = await invoke(handler,{body:{action:"confirm",token,details}});
      assert.equal(confirm.status,200);
      assert.equal(confirm.payload.method,details.method);
      assert.equal(confirm.payload.already_confirmed,false);
      const repeat = await invoke(handler,{body:{action:"confirm",token,details}});
      assert.equal(repeat.payload.already_confirmed,true);
      const stored = await db.database.query("select * from crm_inquiries where id=$1",[row.id]);
      assert.equal(stored.rows.length,1);
      assert.equal(stored.rows[0].confirmation_method,details.method);
      assert(stored.rows[0].interest_confirmed_at);
      const reloaded = await invoke(handler,{body:{action:"load",token}});
      assert.equal(reloaded.payload.confirmed,true);
    }
    assert.equal(db.state.externalRequests.length,0);
    const counts = await db.database.query("select count(*)::int as n from crm_inquiries");
    assert.equal(counts.rows[0].n,3);
  } finally {globalThis.fetch=original; await db.close();}
});

test("actual inquiry handler creates welcome link and confirmation notification using mocked mail transport", async () => {
  const db = await leadDatabase();
  configureLeadTests();
  process.env.GOOGLE_ADS_CONFIRMATION_SECRET = "test-only-secret-for-confirmation-testing";
  process.env.LEAD_DELIVERY_DISABLED = "false";
  process.env.GOOGLE_ADS_INTRO_EMAIL_ENABLED = "true";
  process.env.GOOGLE_ADS_CONFIRMATION_NOTIFICATION_ENABLED = "true";
  delete process.env.LEADS_SHEET_URL;
  const original = globalThis.fetch;
  const mail = [];
  globalThis.fetch = async (url,options) => {
    if (String(url) === "https://api.resend.com/emails") {
      mail.push(JSON.parse(options.body));
      return new Response(JSON.stringify({id:"simulated-mail"}),{status:200});
    }
    return db.fetch(url,options);
  };
  try {
    const inquiry = await invoke(leadHandler,{body:{
      name:"Joe Smith",email:"joe@example.test",business_name:"Joe Smith Test",website_url:"example.com",
      services:["google-ads"],offer:"intro",ack:"on",budget:"$450–$749",followup:"email",
      submission_key:randomUUID(),attribution:{form_id:"google-ads-offer-inquiry",submission_page:"/google-ads-launch-offer"}
    }});
    assert.equal(inquiry.status,200);
    assert.equal(mail.length,2);
    const customer = mail.find(m=>m.to.includes("joe@example.test"));
    assert(customer);
    const token = customer.text.match(/google-ads-confirm#([^\s]+)/)[1];
    assert.equal((await invoke(handler,{body:{action:"load",token}})).payload.name,"Joe Smith");
    const response = await invoke(handler,{body:{action:"confirm",token,details:{method:"email",authorized:true}}});
    assert.equal(response.status,200);
    assert.equal(mail.length,3);
    assert.equal(mail[2].to[0],"colonnamedia@gmail.com");
    assert.match(mail[2].subject,/interest confirmed/);
    await invoke(handler,{body:{action:"confirm",token,details:{method:"email",authorized:true}}});
    assert.equal(mail.length,3);
    assert.equal(db.state.externalRequests.length,0);
  } finally {globalThis.fetch=original; await db.close();}
});
