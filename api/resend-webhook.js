import { Webhook } from "svix";
import { db, headers } from "../lib/crm/server.js";

export const config = { api: { bodyParser: false } };
const relevant = new Set(["email.sent", "email.delivered", "email.delivery_delayed", "email.bounced", "email.failed", "email.suppressed"]);

async function rawBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > 65536) throw Error("Payload too large");
    chunks.push(bytes);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export default async function handler(req, res) {
  headers(res);
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (!process.env.RESEND_WEBHOOK_SECRET) return res.status(503).json({ error: "Webhook unavailable" });
  let event;
  try {
    const payload = await rawBody(req);
    event = new Webhook(process.env.RESEND_WEBHOOK_SECRET).verify(payload, {
      "svix-id": String(req.headers["svix-id"] || ""),
      "svix-timestamp": String(req.headers["svix-timestamp"] || ""),
      "svix-signature": String(req.headers["svix-signature"] || ""),
    });
  } catch {
    return res.status(400).json({ error: "Invalid webhook" });
  }
  if (!relevant.has(event.type)) return res.status(200).json({ ok: true });
  const recipient = Array.isArray(event.data?.to) ? event.data.to[0] : "";
  const providerId = event.data?.email_id;
  const when = new Date(event.created_at);
  if (typeof providerId !== "string" || !/^[a-f\d-]{36}$/i.test(providerId) ||
      typeof recipient !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) ||
      !Number.isFinite(when.getTime())) return res.status(400).json({ error: "Invalid event" });
  const reason = String(event.data?.bounce?.message || event.data?.error?.message || "").slice(0, 500);
  try {
    const result = await db().from("crm_email_delivery_events").upsert({
      webhook_id: String(req.headers["svix-id"]),
      provider_id: providerId,
      recipient: recipient.toLowerCase(),
      event: event.type,
      occurred_at: when.toISOString(),
      reason,
    }, { onConflict: "webhook_id", ignoreDuplicates: true });
    if (result.error) throw result.error;
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Resend webhook persistence failed", error?.code || "unknown");
    return res.status(503).json({ error: "Temporarily unavailable" });
  }
}
