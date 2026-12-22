const version = "2024-06-20";
const problem = (message) => Object.assign(new Error(message), { status: 409 });
export async function stripe(path, params, idempotencyKey) {
  const key = process.env.COLONNA_STRIPE_SECRET_KEY;
  if (!key || (process.env.VERCEL_ENV !== "production" && !/^(rk|sk)_test_/.test(key))) {
    throw Object.assign(new Error("Online lookup is unavailable. Please use the request form below."), { status: 503 });
  }
  const url = new URL("https://api.stripe.com/v1/" + path);
  const headers = { Authorization: "Bearer " + key, "Stripe-Version": version };
  const options = { method: "GET", headers };
  if (idempotencyKey) {
    options.method = "POST";
    headers["Idempotency-Key"] = idempotencyKey;
    options.body = new URLSearchParams(params);
  } else {
    url.search = new URLSearchParams(params);
  }
  const response = await fetch(url, options);
  if (!response.ok) throw problem("Stripe could not confirm this plan. Please use the request form below.");
  return response.json();
}
async function list(path, params) {
  const rows = [];
  let cursor;
  do {
    const page = await stripe(path, { ...params, limit: 100, ...(cursor && { starting_after: cursor }) });
    rows.push(...page.data);
    cursor = page.has_more && page.data.at(-1)?.id;
  } while (cursor);
  return rows;
}
export async function customerPlans(email) {
  const escaped = email.replaceAll("\\","\\\\").replaceAll("'","\\'");
  const customers = [];
  let page;
  do {
    const result = await stripe("customers/search", { query: "email:'" + escaped + "'", limit: 100, ...(page && {page}) });
    customers.push(...result.data.filter(c => c.email?.toLowerCase() === email));
    page = result.next_page;
  } while (page);
  const plans = await Promise.all(customers.map(c => list("subscriptions", { customer: c.id, status: "active" })));
  return plans.flat().filter(s => s.metadata?.cancellation_policy === "one_final_renewal" && s.collection_method === "charge_automatically" && !s.schedule && !s.pause_collection && !s.pending_update && !s.cancel_at_period_end && s.items.data.length === 1 && !s.items.has_more && s.items.data[0].price.recurring?.usage_type === "licensed");
}
export async function quote(plan) {
  const item = plan.items.data[0];
  const product = typeof item.price.product === "string"
    ? await stripe("products/" + item.price.product, {})
    : item.price.product;
  const name = product?.name || item.price.nickname || "Recurring service";
  if (plan.cancel_at) return { id: plan.id, name, end: plan.cancel_at, scheduled: true };
  const bill = await stripe("invoices/upcoming", { subscription: plan.id });
  const line = bill.lines.data.find(l => l.subscription_item === item.id && !l.proration && l.period.start === plan.current_period_end);
  if (!line || line.period.end <= line.period.start || line.period.start <= Date.now()/1000) return null;
  return { id: plan.id, name, renewal: line.period.start, end: line.period.end, scheduled: false };
}
export async function confirmPlan(plan, expected) {
  const current = await quote(plan);
  if (current?.scheduled && current.end === expected.end) return current;
  if (!current || current.scheduled || current.end !== expected.end || current.renewal !== expected.renewal) throw problem("The billing dates changed. Review your plan again.");
  const result = await stripe("subscriptions/" + plan.id, { cancel_at: current.end, proration_behavior: "none" }, "final-renewal-" + plan.id + "-" + current.end);
  if (result.cancel_at !== current.end) throw problem("Stripe did not confirm the end date. Please contact support.");
  return { ...current, scheduled: true };
}
