import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {customerPlans,confirmPlan,quote} from "../lib/billing/plans.js";
import handler from "../api/billing-access.js";
import {invoke,configureLeadTests} from "./helpers/lead-database.mjs";

test("one final renewal uses Stripe dates across February and rejects a stale confirmation", async t => {
  const renewal = Date.UTC(2031,1,28)/1000;
  const end = Date.UTC(2031,2,31)/1000;
  const plan = {id:"sub_test", current_period_end: renewal, metadata:{cancellation_policy:"one_final_renewal"},collection_method:"charge_automatically",items:{data:[{id:"si_test",price:{recurring:{usage_type:"licensed"},product:{name:"Social media management"}}}]}};
  process.env.COLONNA_STRIPE_SECRET_KEY="rk_test_fixture";
  const writes = [];
  const customers = [{id:"cus_a",email:"sample@example.com"},{id:"cus_b",email:"SAMPLE@EXAMPLE.COM"}];
  t.mock.method(globalThis,"fetch",async (url, opts) => {
    let data;
    if (url.pathname.endsWith("/search")) data = {data:customers};
    else if (url.pathname.endsWith("/subscriptions")) data = {data:url.searchParams.get("customer")==="cus_b"?[plan]:[]};
    else if (url.pathname.endsWith("/upcoming")) data = {lines:{data:[{subscription_item:"si_test",period:{start:renewal,end},proration:false}]}};
    else if (opts.method === "POST") {
      writes.push(opts);
      assert.equal(opts.body.get("cancel_at"),String(end));
      data = {cancel_at:end};
    } else throw Error("Unexpected request");
    return Response.json(data);
  });
  assert.equal((await customerPlans("sample@example.com")).length,1);
  const dates=await quote(plan);
  assert.deepEqual([dates.renewal,dates.end],[renewal,end]);
  await assert.rejects(confirmPlan(plan,{...dates,renewal:renewal-1}),/changed/);
  assert.equal(writes.length,0);
  assert.equal((await confirmPlan(plan,dates)).scheduled,true);
  await confirmPlan({...plan,cancel_at:end},dates);
  assert.equal(writes.length,1);
});

test("private link issuance is limited and a redeemed token cannot create a second session",async () => {
  const pg = new PGlite();
  try {
    await pg.exec("create role anon; create role authenticated; create role service_role;");
    await pg.exec(await readFile(new URL("../database/billing-access.sql", import.meta.url),"utf8"));
    const issue = () => pg.query("select issue_billing_access('example@example.com','network','digest') as ok");
    assert.equal((await issue()).rows[0].ok,true);
    assert.equal((await issue()).rows[0].ok,false);
    const exchange = () => pg.query("update billing_access set session_hash='session' where token_hash='digest' and session_hash is null and created_at>now()-interval '15 minutes' returning email");
    assert.equal((await exchange()).rows.length,1);
    assert.equal((await exchange()).rows.length,0);
  } finally { await pg.close(); }
});

test("requesting a lookup with no Stripe key leaves manual review available",async () => {
  configureLeadTests();
  delete process.env.COLONNA_STRIPE_SECRET_KEY;
  assert.deepEqual((await invoke(handler,{method:"GET"})).payload,{available:false});
  assert.equal((await invoke(handler,{body:{action:"request",email:"example@example.com"}})).status,503);
});
