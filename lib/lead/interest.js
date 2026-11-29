import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
const secret = () => {
  const key = process.env.GOOGLE_ADS_CONFIRMATION_SECRET;
  if (!key || key.length < 32) throw new Error("Confirmation service not configured");
  return key;
};
const sign = (payload) => createHmac("sha256", secret()).update(payload).digest("base64url");
export function interestToken(id, now = Date.now()) {
  const payload = id + "." + Math.floor(now / 1000 + 14 * 86400);
  return payload + "." + sign(payload);
}
export function verifyInterestToken(token, now = Date.now()) {
  const match = /^([0-9a-f-]{36})\.(\d{10})\.([\w-]{43})$/i.exec(String(token || ""));
  if (!match || !z.string().uuid().safeParse(match[1]).success || Number(match[2]) <= now / 1000) return null;
  const expected = Buffer.from(sign(match[1] + "." + match[2]));
  return timingSafeEqual(expected, Buffer.from(match[3])) ? match[1] : null;
}
export function interestLink(id) {
  return "https://www.colonnamedia.com/google-ads-confirm#" + interestToken(id);
}
export const interestDetails = z.object({
  method: z.enum(["email","call","form"]),
  authorized: z.literal(true),
  phone: z.string().trim().max(100).default(""),
  preferredTime: z.string().trim().max(200).default(""),
  services: z.string().trim().max(2000).default(""),
  area: z.string().trim().max(500).default(""),
}).superRefine((v, ctx) => {
  if (v.method === "call" && (!v.phone || !v.preferredTime)) ctx.addIssue({code:"custom", message:"Enter a phone number and preferred time."});
  if (v.method === "form" && (!v.services || !v.area)) ctx.addIssue({code:"custom", message:"Enter your services and service area."});
}).transform(v => v.method === "call" ? {method:v.method,phone:v.phone,preferredTime:v.preferredTime} : v.method === "form" ? {method:v.method,services:v.services,area:v.area} : {method:v.method});
