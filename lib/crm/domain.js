import { z } from "zod";
export const SERVICES = {
  website: "Website design",
  "social-media": "Social media management",
  "google-ads": "Google Ads",
  "meta-ads": "Meta Ads",
  photography: "Photography",
  videography: "Videography",
  consulting: "Marketing consulting",
  automations: "Automations & systems",
};
const text = z.string().trim().max(2000);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) =>
      !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v),
  );
const optionalDate = z.union([date, z.literal("")]).default("");
export const contactSchema = z.object({
  name: text.min(1).max(120),
  email: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  business: text.default(""),
  phone: text.max(100).default(""),
  website: text.default(""),
  kind: z.enum(["lead", "client"]).default("lead"),
  stage: z
    .enum(["new", "contacted", "qualified", "proposal", "won"])
    .default("new"),
  services: z
    .array(z.enum(Object.keys(SERVICES)))
    .max(8)
    .default([]),
  source: text.default("Manual entry"),
  notes: z.string().max(10000).default(""),
  follow_up: optionalDate,
  marketing_consent: z.boolean().default(false),
});
export const jobSchema = z
  .object({
    contact_id: z.string().uuid(),
    title: text.min(1).max(200),
    services: z
      .array(z.enum(Object.keys(SERVICES)))
      .min(1)
      .max(8),
    mode: z.enum(["one-time", "recurring"]),
    status: z.enum(["planned", "active", "paused", "completed", "cancelled"]),
    start_date: optionalDate,
    end_date: optionalDate,
    auto_close: z.boolean().default(false),
    scope: z.string().max(20000).default(""),
    monthly_cents: z.number().int().min(0).max(100000000).default(0),
    project_cents: z.number().int().min(0).max(100000000).default(0),
  })
  .superRefine((v, c) => {
    if (v.status === "active" && !v.start_date)
      c.addIssue({
        code: "custom",
        message: "Set a start date before making a job active",
      });
    if (v.end_date && !v.start_date)
      c.addIssue({
        code: "custom",
        message: "Set a start date before the end date",
      });
    if (v.end_date && v.end_date < v.start_date)
      c.addIssue({
        code: "custom",
        message: "End date must be on or after the start date",
      });
    if (v.auto_close && !v.end_date)
      c.addIssue({
        code: "custom",
        message: "An end date is required for automatic completion",
      });
    if (v.mode === "recurring" && v.auto_close)
      c.addIssue({
        code: "custom",
        message: "Recurring services must be ended explicitly",
      });
  });
export const money = (cents) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );
export function nyDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function effectiveJobStatus(job, today = nyDate()) {
  if (
    job.status === "active" &&
    job.mode === "one-time" &&
    job.auto_close &&
    job.end_date &&
    job.end_date < today
  )
    return "completed";
  return job.status;
}
export function isActiveJob(job, today = nyDate()) {
  return effectiveJobStatus(job, today) === "active" && Boolean(job.start_date) && job.start_date <= today;
}
