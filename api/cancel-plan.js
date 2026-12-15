import { z } from "zod";
import { db, assertOrigin, body, check, fail, headers } from "../lib/crm/server.js";

const requestSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
  business: z.string().trim().max(160).default(""),
  service: z.string().trim().max(160).default(""),
  details: z.string().trim().max(2000).default(""),
  website: z.string().max(0).default(""), // hidden bot trap
});

export default async function handler(req, res) {
  headers(res);
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    assertOrigin(req);
    const { website, ...input } = requestSchema.parse(body(req));
    if (website) return res.status(200).json({ received: true });
    const client = db();
    // A submitted address is unverified. Link it for owner review only; never cancel billing from this form.
    const contacts = check(await client.from("crm_contacts").select("id").ilike("email", input.email).limit(2));
    const recent = check(await client.from("crm_cancellation_requests").select("id,created_at")
      .eq("email", input.email).gte("created_at", new Date(Date.now() - 5 * 60 * 1000).toISOString()).limit(1));
    if (!recent.length) check(await client.from("crm_cancellation_requests").insert({ ...input, contact_id: contacts.length === 1 ? contacts[0].id : null }));
    return res.status(200).json({ received: true });
  } catch (error) {
    return fail(res, error);
  }
}
