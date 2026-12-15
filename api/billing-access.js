import { z } from "zod";
import { body, check, db, fail, hashToken, headers, newToken } from "../lib/crm/server.js";
import { customerPlans, quote, confirmPlan } from "../lib/billing/plans.js";

function billingReady() {
  const key = process.env.COLONNA_STRIPE_SECRET_KEY || "";
  return Boolean(process.env.RESEND_API_KEY && (process.env.VERCEL_ENV === "production" ? /^(sk|rk)_live_/ : /^(sk|rk)_test_/).test(key));
}
const expired = () => Object.assign(new Error("This link expired. Request a new one."), {status: 401});
const secret = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export default async function handler(req,res) {
  headers(res);
  if (req.method === "GET") return res.json({available: billingReady()});
  if (req.method !== "POST") return res.status(405).end();
  try {
    const origin = req.headers.origin;
    const allowed = [process.env.CRM_PUBLIC_ORIGIN || "https://www.colonnamedia.com"];
    if (process.env.VERCEL_ENV === "preview") {
      for (const host of [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL].filter(Boolean)) {
        allowed.push("https://" + host);
      }
    }
    if (!allowed.includes(origin)) return res.status(403).json({error:"Invalid request origin."});
    const input = body(req);
    const client = db();
    if (input.action === "request") {
      const email = z.string().trim().email().max(254).parse(input.email).toLowerCase();
      if (!billingReady()) throw Object.assign(new Error("Please use the cancellation request form below while online lookup is unavailable."), {status:503});
      const token = newToken();
      const network = hashToken(String(req.headers["x-vercel-forwarded-for"] || req.socket?.remoteAddress || "unknown"));
      const issued = check(await client.rpc("issue_billing_access",{address:email,network,digest:hashToken(token)}));
      if (issued) {
        const link = new URL("/cancel-plan",origin);
        link.hash = token;
        const sent = await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json"},body:JSON.stringify({
          from:"Colonna Media LLC <hello@colonnamedia.com>",to:[email],subject:"Your Colonna Media plan access link",
          text:"Open this private link within 15 minutes to review your recurring plans. You can review the final billing dates before confirming a cancellation.\n\n"+link.href+"\n\nIf you did not request this link, you can ignore this email."
        })});
        if (!sent.ok) throw Error("Delivery unavailable");
      }
      return res.json({received:true});
    }
    const cutoff = new Date(Date.now()-15*60000).toISOString();
    if (input.action === "verify") {
      const session = newToken();
      const row = check(await client.from("billing_access").update({session_hash:hashToken(session)}).eq("token_hash",hashToken(secret.parse(input.token))).is("session_hash",null).gt("created_at",cutoff).select("email").maybeSingle());
      if (!row) throw expired();
      return res.json({session});
    }
    const row = check(await client.from("billing_access").select("email").eq("session_hash",hashToken(secret.parse(input.session))).gt("created_at",cutoff).maybeSingle());
    if (!row) throw expired();
    const plans = await customerPlans(row.email);
    if (input.action === "plans") return res.json({plans:(await Promise.all(plans.map(quote))).filter(Boolean)});
    if (input.action !== "confirm") return res.status(400).end();
    const plan = plans.find(p=>p.id===input.id);
    if (!plan) throw expired();
    return res.json(await confirmPlan(plan,input));
  } catch(error) { return fail(res,error); }
}
