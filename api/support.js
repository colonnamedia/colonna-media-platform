import { z } from "zod";
import { body, fail, headers, OWNER_EMAIL } from "../lib/crm/server.js";

const topics = {
  technical: "Website technical issue",
  update: "Update an existing website or project",
  services: "Request an additional service",
  billing: "Billing or invoice question",
  other: "Something else",
};
const inputSchema = z.object({
  topic: z.enum(Object.keys(topics)),
  name: z.string().trim().min(1).max(120).regex(/^[^\r\n]+$/),
  email: z.string().trim().email().max(254),
  business: z.string().trim().max(160),
  message: z.string().trim().min(1).max(4000),
  requestId: z.string().uuid(),
});

export default async function handler(req, res) {
  headers(res);
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const origins = [process.env.CRM_PUBLIC_ORIGIN || "https://www.colonnamedia.com"];
    if (process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL) {
      origins.push("https://" + process.env.VERCEL_URL);
    }
    if (!origins.includes(req.headers.origin)) return res.status(403).json({ error: "Invalid origin" });
    const fields = body(req);
    if (fields.company_url) return res.status(200).json({ received: true });
    const input = inputSchema.parse(fields);
    if (!process.env.RESEND_API_KEY) throw new Error("Mail unavailable");
    const topic = topics[input.topic];
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + process.env.RESEND_API_KEY,
        "Content-Type": "application/json",
        "Idempotency-Key": "support-" + input.requestId,
      },
      body: JSON.stringify({
        from: "Colonna Media LLC <hello@colonnamedia.com>",
        to: [OWNER_EMAIL],
        reply_to: input.email,
        subject: "Client support | " + topic,
        text: [topic, "", "Name: " + input.name, "Email: " + input.email,
          "Business: " + (input.business || "Not provided"), "", input.message].join("\n"),
      }),
    });
    if (!response.ok) throw new Error("Mail unavailable");
    return res.status(200).json({ received: true });
  } catch (error) {
    return fail(res, error);
  }
}
