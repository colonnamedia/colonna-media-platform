import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { JSDOM } from "jsdom";
import { build } from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import leadHandler from "../api/send-email.js";
import crmHandler from "../api/crm.js";
import linksHandler from "../api/links.js";
import { captureLead, allRows } from "../lib/crm/server.js";
import { normalizeAttribution } from "../lib/lead/validate.js";
import { filterInquiries, funnel, inquiriesCSV } from "../lib/lead/report.js";

test("suspicious and spam inquiries stay available but do not inflate the default funnel", () => {
  const inquiries = [
    { id: "real", created_at: "2026-12-11T14:00:00Z", stage: "new", moderation_status: "normal" },
    { id: "flagged", created_at: "2026-12-11T14:00:00Z", stage: "new", moderation_status: "suspicious" },
    { id: "spam", created_at: "2026-12-11T14:00:00Z", stage: "new", moderation_status: "spam" },
  ];
  const normal = filterInquiries(inquiries, { archive: "current" });
  assert.deepEqual(normal.map((i) => i.id), ["real"]);
  assert.equal(funnel(normal)[0].count, 1);
  assert.deepEqual(filterInquiries(inquiries, { archive: "current", moderation: "spam" }).map((i) => i.id), ["spam"]);
  assert.equal(filterInquiries(inquiries, { archive: "current", moderation: "all" }).length, 3);
  assert(inquiriesCSV(inquiries).includes("moderation_status"));
});
import { linksSchema } from "../lib/site/links-schema.js";
import { DEFAULT_LINKS, safePublicURL } from "../lib/site/links-content.js";
import {
  leadDatabase,
  configureLeadTests,
  invoke,
  sampleLead,
  OWNER_ID,
  ORIGIN,
  TOKEN,
} from "./helpers/lead-database.mjs";

test("five live form entry points → API → transactional PostgreSQL → protected admin payload → display", async () => {
  const db = await leadDatabase();
  configureLeadTests();
  const savedFetch = globalThis.fetch;
  globalThis.fetch = db.fetch;
  try {
    const bundle = await build({
      entryPoints: ["assets/lead-attribution.js"],
      bundle: true,
      format: "iife",
      write: false,
    });
    const tracker = bundle.outputFiles[0].text;
    for (const [file, id, service] of [
      ["contact.html", "cform", "website"],
      ["start.html", "lpform", "google-ads"],
      ["web-design-ads.html", "web-design-inquiry", "website"],
      ["google-ads-management.html", "google-ads-inquiry", "google-ads"],
      ["photography.html", "photography-inquiry", "photography"],
    ]) {
      const html = await fs.readFile(file, "utf8");
      const dom = new JSDOM(html, {
        url:
          ORIGIN +
          "/" +
          file.replace(".html", "") +
          "?utm_source=google&utm_medium=cpc&utm_campaign=qa-" +
          service +
          "&utm_content=creative-a&utm_term=local&gclid=qa-click&fbclid=qa-fb",
        referrer: "https://www.google.com/",
        runScripts: "outside-only",
      });
      const win = dom.window;
      Object.defineProperty(win.crypto, "randomUUID", { value: randomUUID });
      const tagEvents = [];
      win.gtag = (...args) => tagEvents.push(args);
      let requestBody, response;
      win.fetch = async (url, options) => {
        assert.equal(url, "/api/send-email");
        requestBody = JSON.parse(options.body);
        response = await invoke(leadHandler, {
          body: requestBody,
          headers: { referer: win.location.href },
        });
        return new Response(JSON.stringify(response.payload), {
          status: response.status,
          headers: { "Content-Type": "application/json" },
        });
      };
      win.IntersectionObserver = class {
        observe() {}
        unobserve() {}
      };
      win.matchMedia = () => ({ matches: false });
      win.eval(tracker);
      win.leadAttribution = win.ColonnaLead.attribution;
      win.submissionKey = win.ColonnaLead.submissionKey;
      const script = await fs.readFile(
        file === "start.html" || file === "contact.html"
          ? "assets/app.js"
          : "assets/ad-pages.js",
        "utf8",
      );
      win.eval(script.replace(/^import[^\n]*\n/gm, ""));
      if (file === "start.html")
        for (const match of html.matchAll(
          /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g,
        ))
          if (match[1].includes("var form=document.getElementById('lpform')"))
            win.eval(match[1].replace(/^import[^\n]*\n/gm, ""));
      const form = win.document.getElementById(id);
      assert(form, file + " form");
      form.querySelector('[name="name"]').value = "QA " + service;
      form.querySelector('[name="email"]').value = "shared@example.test";
      const message = form.querySelector('[name="message"]');
      if (message)
        message.value =
          "The visitor’s exact message. Source: this is my own sentence.";
      form
        .querySelectorAll('[name="services"]')
        .forEach((box) => (box.checked = box.value === service));
      const type = form.querySelector('[name="project_type"]');
      if (type) type.selectedIndex = 1;
      const phone = form.querySelector('[name="phone"]');
      assert(phone, file + " has a phone field");
      if (file === "contact.html" || file === "start.html") {
        const call = form.querySelector('[name="followup"][value="call"]');
        call.checked = true;
        call.dispatchEvent(new win.Event("change", { bubbles: true }));
        assert.equal(phone.required, true, file + " call needs a number");
        assert.equal(phone.checkValidity(), false);
        phone.value = "412-555-0123";
      }
      if (file === "photography.html") {
        phone.value = "412-555-0123";
        const setting = form.querySelector('[name="session_setting"]');
        const area = form.querySelector('[name="location"]');
        setting.value = "On location";
        setting.dispatchEvent(new win.Event("change", { bubbles: true }));
        assert.equal(area.required, true);
        assert.equal(area.closest("#photo-location-details").hidden, false);
        area.value = "Downtown Pittsburgh";
      }
      db.state.failDatabase = true;
      form.dispatchEvent(
        new win.Event("submit", { bubbles: true, cancelable: true }),
      );
      for (let i = 0; i < 150 && !response; i++)
        await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(response?.status, 503, file + " outage");
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.equal(tagEvents.filter(([type, name]) => type === "event" && name === "conversion").length, 0);
      assert.match(form.textContent, /could not|couldn.t/i);
      assert.equal(form.querySelector("button[type=submit]").disabled, false);
      const retryKey = requestBody.submission_key;
      response = undefined;
      db.state.failDatabase = false;
      form.dispatchEvent(
        new win.Event("submit", { bubbles: true, cancelable: true }),
      );
      for (let i = 0; i < 150 && !response; i++)
        await new Promise((resolve) => setTimeout(resolve, 10));
      assert.equal(response?.status, 200, file + JSON.stringify(response));
      assert.equal(requestBody.submission_key, retryKey);
      if (["contact.html", "start.html", "photography.html"].includes(file))
        assert.equal(requestBody.phone, "412-555-0123");
      if (["contact.html", "start.html"].includes(file))
        assert.equal((await invoke(leadHandler, { body: { ...requestBody, phone: "" } })).status, 400);
      assert.equal(requestBody.attribution.utm_campaign, "qa-" + service);
      assert.equal(
        requestBody.message,
        "The visitor’s exact message. Source: this is my own sentence.",
      );
      assert.match(form.textContent, /request was sent|inquiry was sent/i);
      assert.deepEqual(
        JSON.parse(JSON.stringify(tagEvents.filter(([type, name]) => type === "event" && name === "conversion"))),
        [["event", "conversion", {
          send_to: "AW-18441272783/LF1DCJqMnbEdEM_7vdlE",
          value: 325,
          currency: "USD",
        }]],
      );
      form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
      assert.equal(tagEvents.filter(([type, name]) => type === "event" && name === "conversion").length, 1);
      const record = (
        await db.database.query(
          "select * from public.crm_inquiries where submission_key=$1",
          [requestBody.submission_key],
        )
      ).rows[0];
      assert.equal(record.submission_page, "/" + file.replace(".html", ""));
      assert.equal(record.form_id, requestBody.attribution.form_id);
      assert.equal(record.gclid, "qa-click");
      assert.equal(record.fbclid, "qa-fb");
      assert.equal(record.utm_content, "creative-a");
      assert.equal(record.utm_term, "local");
      assert.deepEqual(record.service_ids, [service]);
      assert.equal(record.message, requestBody.message);
      if (file === "photography.html") {
        assert.equal(requestBody.session_setting, "On location");
        assert.equal(record.location, "On location: Downtown Pittsburgh");
      }
      assert(record.contact_id);
      // Retries use the same key and receive a success without another inquiry or email.
      assert.equal(
        (await invoke(leadHandler, { body: requestBody })).status,
        200,
      );
      assert.equal(
        (
          await db.database.query(
            "select count(*)::int as count from public.crm_inquiries where submission_key=$1",
            [requestBody.submission_key],
          )
        ).rows[0].count,
        1,
      );
      dom.window.close();
    }
    const inquiries = (
      await db.database.query(
        "select * from public.crm_inquiries order by created_at",
      )
    ).rows;
    assert.equal(inquiries.length, 5);
    assert.equal(new Set(inquiries.map((i) => i.contact_id)).size, 1);
    const list = await invoke(crmHandler, {
      method: "GET",
      query: { action: "list" },
      headers: { authorization: "Bearer " + TOKEN("aal2") },
    });
    assert.equal(list.status, 200, JSON.stringify(list));
    assert.equal(list.payload.inquiries.length, 5);
    assert.equal(list.payload.contacts.length, 1);
    await fs.mkdir("tmp", { recursive: true });
    await build({
      entryPoints: ["admin-app/Attribution.jsx"],
      bundle: true,
      platform: "node",
      format: "esm",
      outfile: "tmp/qa-attribution.mjs",
      external: ["react"],
    });
    const { default: Report } = await import("../tmp/qa-attribution.mjs");
    const rendered = renderToStaticMarkup(
      React.createElement(Report, {
        inquiries: list.payload.inquiries,
        onStage: () => {},
      }),
    );
    assert(rendered.includes("qa-photography"));
    assert(rendered.includes("photography-inquiry"));
    assert(rendered.includes("qa-click"));
    assert(!rendered.includes("conversion rate"));
    assert.equal(db.state.externalRequests.length, 0);
  } finally {
    globalThis.fetch = savedFetch;
    await db.close();
  }
});

test("Google Ads launch offer tracks one conversion only after API success", async () => {
  const html = await fs.readFile("google-ads-launch-offer.html", "utf8");
  const script = await fs.readFile("assets/search-offer.js", "utf8");
  const { searchOffers } = await import("../lib/lead/search-offer.js");
  const dom = new JSDOM(html, { url: ORIGIN + "/google-ads-launch-offer", runScripts: "outside-only" });
  const win = dom.window;
  const events = [];
  let success = false;
  win.gtag = (...args) => events.push(args);
  win.searchOffers = searchOffers;
  win.leadAttribution = () => ({ submission_page: "/google-ads-launch-offer" });
  win.submissionKey = () => "offer-test";
  win.fetch = async (url, options) => {
    assert.equal(JSON.parse(options.body).phone, "412-555-0123");
    return new Response(JSON.stringify({ success }), { status: 200 });
  };
  win.eval(script.replace(/^import[^\n]*\n/gm, ""));
  const form = win.document.getElementById("ads-inquiry");
  for (const [name, value] of Object.entries({
    name: "QA Person", business_name: "QA Business", email: "qa@example.test",
    website_url: "qa.example.test", offer: "intro", budget: "Under $450", followup: "email",
  })) form.elements[name].value = value;
  form.elements.ack.checked = true;
  assert.equal(form.elements.phone.closest(".field").hidden, false);
  assert.equal(form.elements.phone.disabled, false);
  assert.equal(form.elements.phone.required, false);
  form.elements.followup.value = "call";
  form.elements.followup.dispatchEvent(new win.Event("change", { bubbles: true }));
  assert.equal(form.elements.phone.required, true);
  assert.equal(form.elements.phone.checkValidity(), false);
  form.elements.phone.value = "412-555-0123";
  const submit = () => form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
  const conversions = () => events.filter(([type, name]) => type === "event" && name === "conversion");
  submit();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(conversions().length, 0, "a 200 response without success is not a lead");
  assert.equal(form.querySelector("button").disabled, false);
  success = true;
  submit();
  await new Promise((resolve) => setTimeout(resolve, 0));
  submit();
  assert.equal(conversions().length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(conversions()[0])), ["event", "conversion", {
    send_to: "AW-18441272783/LF1DCJqMnbEdEM_7vdlE", value: 325, currency: "USD",
  }]);
  dom.window.close();
});

test("photography setting is required and owner notification contains the selected setting and area", async () => {
  const db = await leadDatabase();
  configureLeadTests();
  const previousFetch = globalThis.fetch;
  const deliveries = [];
  process.env.LEAD_DELIVERY_DISABLED = "false";
  process.env.LEAD_AUTOREPLY_ENABLED = "false";
  process.env.LEADS_SHEET_URL = "";
  globalThis.fetch = async (url, options) => {
    if (String(url) === "https://api.resend.com/emails") {
      deliveries.push(JSON.parse(options.body));
      return new Response(JSON.stringify({ id: "local-accepted" }), { status: 200 });
    }
    return db.fetch(url, options);
  };
  const submission = (setting, area) => ({
    name: "Photography QA",
    email: "photography-qa@example.test",
    services: ["photography"],
    project_type: "Team headshots",
    session_setting: setting,
    location: area,
    message: "Please photograph our team.",
    submission_key: randomUUID(),
    attribution: { submission_page: "/photography", form_id: "photography-inquiry", utm_campaign: "qa-photo" },
  });
  try {
    assert.equal((await invoke(leadHandler, { body: submission("", "") })).status, 400);
    assert.equal((await invoke(leadHandler, { body: submission("On location", "") })).status, 400);
    assert.equal(deliveries.length, 0);
    const inStudio = await invoke(leadHandler, { body: submission("In studio", "stale hidden value") });
    assert.equal(inStudio.status, 200);
    const onLocation = await invoke(leadHandler, { body: submission("On location", "Downtown Pittsburgh") });
    assert.equal(onLocation.status, 200);
    assert.equal(deliveries.length, 2);
    assert.equal(deliveries[0].to[0], "colonnamedia@gmail.com");
    assert.match(deliveries[0].html, /Photography session:<\/strong> In studio/);
    assert.match(deliveries[0].html, /Not applicable — in studio/);
    assert.match(deliveries[1].html, /Photography session:<\/strong> On location/);
    assert.match(deliveries[1].html, /Proposed location or area:<\/strong> Downtown Pittsburgh/);
    const rows = (await db.database.query("select location, message, utm_campaign from public.crm_inquiries order by created_at")).rows;
    assert.deepEqual(rows.map((row) => row.location).sort(), ["In studio", "On location: Downtown Pittsburgh"]);
    assert(rows.every((row) => row.message === "Please photograph our team." && row.utm_campaign === "qa-photo"));
  } finally {
    globalThis.fetch = previousFetch;
    configureLeadTests();
    await db.close();
  }
});

test("repeat and concurrent submissions preserve owner state; failure rolls back contact and inquiry", async () => {
  const db = await leadDatabase();
  configureLeadTests();
  const fetch = globalThis.fetch;
  globalThis.fetch = db.fetch;
  try {
    await captureLead(sampleLead(), ["website"]);
    await db.database.exec(
      "update public.crm_contacts set notes='Owner notes',stage='qualified',archived_at=now(),source='Owner source' where email='lead@example.test'",
    );
    await Promise.all(
      Array.from({ length: 8 }, () =>
        captureLead(sampleLead({ email: "LEAD@example.test" }), [
          "photography",
        ]),
      ),
    );
    let contacts = (
      await db.database.query("select * from public.crm_contacts")
    ).rows;
    assert.equal(contacts.length, 1);
    assert.equal(contacts[0].notes, "Owner notes");
    assert.equal(contacts[0].stage, "qualified");
    assert(contacts[0].archived_at);
    assert.equal(contacts[0].source, "Owner source");
    assert.equal(
      (
        await db.database.query(
          "select count(*)::int as n from public.crm_inquiries",
        )
      ).rows[0].n,
      9,
    );
    const broken = sampleLead({ email: "rollback@example.test", name: null });
    assert.equal(await captureLead(broken, ["website"]), false);
    assert.equal(
      (
        await db.database.query(
          "select count(*)::int as n from public.crm_contacts where email='rollback@example.test'",
        )
      ).rows[0].n,
      0,
    );
  } finally {
    globalThis.fetch = fetch;
    await db.close();
  }
});

test("protected stage changes, cumulative cohorts, archive state, CSV and link content concurrency", async () => {
  const db = await leadDatabase();
  configureLeadTests();
  const fetch = globalThis.fetch;
  globalThis.fetch = db.fetch;
  try {
    const saved = await captureLead(sampleLead(), ["website"]);
    const base = { headers: { authorization: "Bearer " + TOKEN("aal2") } };
    assert.equal(
      (
        await invoke(crmHandler, {
          ...base,
          query: { action: "inquiry-stage" },
          body: { id: saved.id, stage: "won" },
        })
      ).status,
      200,
    );
    let record = (
      await db.database.query(
        "select * from public.crm_inquiries where id=$1",
        [saved.id],
      )
    ).rows[0];
    assert.equal(record.stage, "won");
    assert.equal(record.archived_at, null);
    assert.equal(record.stage_history.length, 1);
    assert.deepEqual(
      funnel([record]).map((row) => row.count),
      [1, 1, 1, 1, 1],
    );
    assert.equal(
      (
        await invoke(crmHandler, {
          query: { action: "inquiry-stage" },
          body: { id: saved.id, stage: "new" },
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await invoke(crmHandler, {
          ...base,
          headers: { authorization: "Bearer " + TOKEN("aal1") },
          query: { action: "inquiry-stage" },
          body: { id: saved.id, stage: "new" },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await invoke(crmHandler, {
          ...base,
          headers: { ...base.headers, origin: "https://attacker.example" },
          query: { action: "links-save" },
          body: { config: DEFAULT_LINKS, version: 0 },
        })
      ).status,
      403,
    );
    const first = await invoke(crmHandler, {
      ...base,
      query: { action: "links-save" },
      body: { config: DEFAULT_LINKS, version: 0 },
    });
    assert.equal(first.status, 200, JSON.stringify(first));
    assert.equal(first.payload.version, 1);
    const config = {
      ...DEFAULT_LINKS,
      title: "Updated from protected controls",
    };
    assert.equal(
      (
        await invoke(crmHandler, {
          ...base,
          query: { action: "links-save" },
          body: { config, version: 0 },
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await invoke(crmHandler, {
          ...base,
          query: { action: "links-save" },
          body: { config, version: 1 },
        })
      ).status,
      200,
    );
    assert.equal(
      (await invoke(linksHandler, { method: "GET" })).payload.config.title,
      config.title,
    );
    const csv = inquiriesCSV([
      {
        ...record,
        name: '   =HYPERLINK("unsafe")',
        message: 'a,"b"\nnext line',
      },
    ]);
    assert(csv.includes("'   =HYPERLINK"));
    assert(csv.includes('a,""b""\nnext line'));
    assert.equal(
      filterInquiries([record], {
        archive: "current",
        campaign: "qa-campaign",
        page: "/contact",
        service: "website",
      }).length,
      1,
    );
    assert.equal(filterInquiries([record], { archive: "archived" }).length, 0);
    assert.equal(
      (
        await db.database.query(
          "select count(*)::int as n from public.crm_events",
        )
      ).rows[0].n,
      3,
    );
    for (const url of [
      "javascript:alert(1)",
      "//evil.example",
      "/%2fevil.example",
      "https://user:password@evil.example",
      "/\\evil.example",
    ])
      assert.equal(safePublicURL(url), false, url);
    assert(
      !linksSchema.safeParse({
        ...DEFAULT_LINKS,
        contact_url: "javascript:alert(1)",
      }).success,
    );
    await db.database.query(
      "insert into public.crm_jobs(contact_id,title,services,mode,status,start_date,scope) values($1,'Active work','[\"website\"]','one-time','active','2026-01-01','QA job')",
      [saved.contact_id],
    );
    assert.equal(
      (
        await invoke(crmHandler, {
          ...base,
          query: { action: "archive" },
          body: { entity: "contact", id: saved.contact_id, archived: true },
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await invoke(crmHandler, {
          ...base,
          query: { action: "archive" },
          body: { entity: "inquiry", id: saved.id, archived: true },
        })
      ).status,
      200,
    );
    assert(
      (
        await db.database.query(
          "select archived_at from public.crm_inquiries where id=$1",
          [saved.id],
        )
      ).rows[0].archived_at,
    );
    assert.equal(
      (
        await invoke(crmHandler, {
          ...base,
          query: { action: "archive" },
          body: { entity: "inquiry", id: saved.id, archived: false },
        })
      ).status,
      200,
    );
    const privileges = (
      await db.database.query(
        "select has_table_privilege('anon','public.crm_site_content','select') as anon_read, has_table_privilege('authenticated','public.crm_site_content','update') as user_write, has_function_privilege('anon','public.crm_capture_inquiry(jsonb,jsonb)','execute') as public_capture",
      )
    ).rows[0];
    assert.deepEqual(privileges, {
      anon_read: false,
      user_write: false,
      public_capture: false,
    });
    assert.equal(db.state.externalRequests.length, 0);
  } finally {
    globalThis.fetch = fetch;
    await db.close();
  }
});

test("attribution survives service → contact navigation and storage failure degrades safely", async () => {
  const result = await build({
    entryPoints: ["assets/lead-attribution.js"],
    bundle: true,
    format: "iife",
    write: false,
  });
  const script = result.outputFiles[0].text;
  const first = new JSDOM("", {
    url:
      ORIGIN +
      "/google-meta-ads-pittsburgh?utm_source=meta&utm_campaign=summer&gclid=first",
    referrer: "https://www.facebook.com/",
    runScripts: "outside-only",
  });
  first.window.eval(script);
  const saved = first.window.sessionStorage.getItem("colonna-lead-touch-v1");
  const second = new JSDOM("", {
    url: ORIGIN + "/contact?service=meta-ads",
    referrer: ORIGIN + "/google-meta-ads-pittsburgh",
    runScripts: "outside-only",
  });
  second.window.sessionStorage.setItem("colonna-lead-touch-v1", saved);
  second.window.eval(script);
  const value = second.window.ColonnaLead.attribution("contact-inquiry", [
    "meta-ads",
  ]);
  assert.equal(value.landing_page, "/google-meta-ads-pittsburgh");
  assert.equal(value.submission_page, "/contact");
  assert.equal(value.utm_campaign, "summer");
  assert.equal(value.referrer, "https://www.facebook.com/");
  Object.defineProperty(second.window, "sessionStorage", {
    get() {
      throw Error("blocked");
    },
  });
  assert.doesNotThrow(() => second.window.eval(script));
  assert.throws(() =>
    normalizeAttribution({ utm_campaign: "x".repeat(501) }, { headers: {} }),
  );
  first.window.close();
  second.window.close();
});
