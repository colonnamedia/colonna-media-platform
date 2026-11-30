import { introOfferEmail } from "../lib/lead/intro-offer-email.js";
import { searchOffers } from "../lib/lead/search-offer.js";
import { z } from "zod";
import { normalizeAttribution } from "../lib/lead/validate.js";
import { captureLead } from "../lib/crm/server.js";
import {
  confirmationSubject,
  confirmationText,
  confirmationHtml,
} from "../lib/lead/confirmation.js";
const escapeHtml = (value = "") =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

// Save every lead to the "Colonna Media Website Leads" Google Sheet (via Apps Script web app).
// Needs LEADS_SHEET_URL and LEADS_SHEET_TOKEN set in Vercel. Never blocks the email if it fails.
async function saveLeadToSheet(lead) {
  const url = process.env.LEADS_SHEET_URL;
  const token = process.env.LEADS_SHEET_TOKEN;
  if (!url || !token) return false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...lead, token }),
      redirect: "follow",
      signal: controller.signal,
    });
    clearTimeout(timer);
    const data = await response.json().catch(() => ({}));
    if (!data.ok)
      console.error("Lead sheet error", data.error || response.status);
    return Boolean(data.ok);
  } catch (error) {
    console.error("Lead sheet request failed", error);
    return false;
  }
}

// The customer acknowledgment is staged behind an explicit delivery switch.
// A verified sender and the owner's per-recipient approval rule are required first.
async function sendConfirmation(
  resendKey,
  { to, firstName, serviceIds, message, business, introductory, budget, websiteUrl },
) {
  if (
    process.env.LEAD_AUTOREPLY_ENABLED !== "true" ||
    !process.env.LEAD_AUTOREPLY_FROM
  )
    return;
  try {
    const content = introductory && process.env.GOOGLE_ADS_INTRO_EMAIL_ENABLED === "true"
      ? introOfferEmail({ firstName, business, budget, websiteUrl })
      : {
          subject: confirmationSubject(firstName),
          text: confirmationText({ firstName, business }),
          html: confirmationHtml({ firstName, serviceIds, message, business }),
        };
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resendKey}`,
      },
      body: JSON.stringify({
        from: process.env.LEAD_AUTOREPLY_FROM,
        to: [to],
        reply_to: "colonnamedia@gmail.com",
        ...content,
      }),
    });
    if (!response.ok)
      console.error("Confirmation email error", response.status);
  } catch (error) {
    console.error("Confirmation email failed", error);
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const resendKey =
    process.env.RESEND_API_KEY || process.env.VITE_RESEND_API_KEY;

  let body;
  try {
    body =
      typeof req.body === "string"
        ? JSON.parse(req.body || "{}")
        : req.body || {};
  } catch {
    return res.status(400).json({ error: "Invalid request" });
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    return res.status(400).json({ error: "Invalid request" });
  const {
    name,
    email,
    business_name,
    service_needed,
    message,
    website,
    phone,
    location,
    session_setting,
    website_url,
    timing,
    services,
    followup,
  } = body;
  const followupLabel =
    followup === "call"
      ? "Quick 15-minute call"
      : followup === "email"
        ? "Email me info"
        : "";
  if (followup === "call" && !String(phone || "").trim())
    return res.status(400).json({ error: "A phone number is required for a call." });
  const serviceLabels = {
    photography: "Photography",
    videography: "Videography",
    "social-media": "Social Media Management",
    consulting: "Marketing Consulting",
    automations: "Automations & Systems",
    "google-ads": "Google Ads Setup",
    "meta-ads": "Meta Ads Setup",
    website: "Website Design",
  };
  if (
    services !== undefined &&
    (!Array.isArray(services) ||
      services.length > 8 ||
      services.some((id) => !Object.hasOwn(serviceLabels, id)))
  )
    return res.status(400).json({ error: "Invalid service selection" });
  const selectedServices =
    [...new Set(services || [])].map((id) => serviceLabels[id]).join(", ") ||
    String(service_needed || "Not specified");
  if (
    [
      business_name,
      phone,
      location,
      website_url,
      timing,
      selectedServices,
    ].some((v) => String(v || "").length > 500)
  )
    return res.status(400).json({ error: "Submission is too long" });

  // Honeypot: accept bot submissions without sending email.
  if (website) return res.status(200).json({ success: true });

  const cleanName = String(name || "").trim();
  const cleanEmail = String(email || "").trim();
  let cleanMessage = String(message || "").trim();
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!cleanName || !emailPattern.test(cleanEmail)) {
    return res
      .status(400)
      .json({ error: "Please enter a valid name and email address" });
  }

  if (
    cleanName.length > 120 ||
    cleanEmail.length > 254 ||
    cleanMessage.length > 5000
  ) {
    return res.status(400).json({ error: "Submission is too long" });
  }

  let attribution, submission_key, project_type;
  try {
    attribution = normalizeAttribution(body.attribution, req);
    submission_key = body.submission_key
      ? z.string().uuid().parse(body.submission_key)
      : null;
    project_type = z
      .string()
      .trim()
      .max(200)
      .parse(body.project_type || "");
  } catch {
    return res.status(400).json({ error: "Invalid form attribution" });
  }
  const page = attribution.submission_page;
  const isPhotographyForm = attribution.form_id === "photography-inquiry";
  const sessionSetting = String(session_setting || "").trim();
  const proposedLocation = String(location || "").trim();
  if (
    isPhotographyForm &&
    (!["In studio", "On location"].includes(sessionSetting) ||
      (sessionSetting === "On location" && !proposedLocation))
  )
    return res.status(400).json({ error: "Choose a session setting and provide the proposed location or area when needed." });
  const savedLocation = isPhotographyForm
    ? sessionSetting === "In studio"
      ? "In studio"
      : `On location: ${proposedLocation}`
    : proposedLocation;

  if (attribution.form_id === "google-ads-offer-inquiry") {
    const offer = Object.hasOwn(searchOffers, body.offer) && searchOffers[body.offer];
    const validText = (value, limit) => typeof value === "string" && value.trim() && value.length <= limit;
    if (!offer || body.ack !== "on" || !validText(business_name, 500) || !validText(website_url, 500) ||
        !["email", "call"].includes(followup) || (followup === "call" && !validText(phone, 500))) {
      return res.status(400).json({ error: "Please complete the required inquiry fields." });
    }
    project_type = offer.label;
    cleanMessage = [
      `Selected offer: ${offer.label}`, body.offering && `Business offering: ${body.offering}`,
      body.account && `Existing Google Ads account: ${body.account}`,
      body.budget && `Monthly Google ad budget: ${body.budget}`,
      body.lead && `Valuable lead: ${body.lead}`,
      `Follow-up preference: ${followup === "call" ? "Phone call" : "Email"}`,
      body.notes && `Additional details: ${body.notes}`,
      `Acknowledged service and payment terms: ${offer.terms}`,
    ].filter(Boolean).join("\n");
    if (cleanMessage.length > 5000) return res.status(400).json({ error: "Submission is too long" });
  }

  // Retain every valid submission and add first-time senders as CRM leads.
  const savedToCrm = await captureLead(
    {
      name: cleanName,
      email: cleanEmail,
      business: String(business_name || ""),
      phone: String(phone || ""),
      services: selectedServices,
      location: savedLocation,
      website_url: String(website_url || ""),
      timing: String(timing || ""),
      followup: followupLabel,
      message: cleanMessage,
      page,
      project_type,
      submission_key,
      ...attribution,
    },
    [...new Set(services || [])],
  ).catch((error) => {
    console.error("CRM lead capture failed", error);
    return false;
  });

  if (!savedToCrm)
    return res
      .status(503)
      .json({ error: "Unable to save your request. Please try again." });
  if (savedToCrm.duplicate) return res.status(200).json({ success: true });

  // Preview and test deployments must opt in to outbound delivery separately.
  const emailDisabled =
    process.env.LEAD_DELIVERY_DISABLED === "true" ||
    process.env.VERCEL_ENV === "preview";
  if (emailDisabled) return res.status(200).json({ success: true });

  // 1) Store the lead in the Google Sheet first, so it's kept even if email has a problem.
  const savedToSheet = await saveLeadToSheet({
    name: cleanName,
    email: cleanEmail,
    phone: String(phone || ""),
    business: String(business_name || ""),
    services: selectedServices,
    location: savedLocation,
    website_url: String(website_url || ""),
    timing: String(timing || ""),
    followup: followupLabel,
    message: cleanMessage,
    page,
    project_type,
    ...attribution,
  });

  // Never report a successful form submission if it was not saved as a CRM lead.
  if (!savedToCrm)
    return res
      .status(503)
      .json({ error: "Unable to save your request. Please try again." });

  // 2) Email the lead to Colonna Media.
  if (!resendKey) {
    console.error("RESEND_API_KEY is not configured");
    return savedToSheet || savedToCrm
      ? res.status(200).json({ success: true })
      : res.status(500).json({ error: "Email service is not configured" });
  }

  // Customer confirmation is independent of the internal notification.
  await sendConfirmation(resendKey, {
    to: cleanEmail,
    websiteUrl: String(website_url || "").trim(),
    introductory: attribution.form_id === "google-ads-offer-inquiry" && body.offer === "intro",
    budget: String(body.budget || "To be confirmed").slice(0, 100),
    firstName: cleanName.split(/\s+/)[0].slice(0, 40),
    serviceIds: [...new Set(services || [])],
    message: cleanMessage,
    business: String(business_name || "").trim(),
  });

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${resendKey}`,
      },
      body: JSON.stringify({
        from: "Colonna Media Website <onboarding@resend.dev>",
        to: ["colonnamedia@gmail.com"],
        reply_to: cleanEmail,
        subject: `New Colonna Media inquiry — ${cleanName}`,
        html: `
          <h2>New Colonna Media Website Inquiry</h2>
          <p><strong>Name:</strong> ${escapeHtml(cleanName)}</p>
          <p><strong>Email:</strong> ${escapeHtml(cleanEmail)}</p>
          <p><strong>Business:</strong> ${escapeHtml(business_name || "Not provided")}</p>
          <p><strong>Service:</strong> ${escapeHtml(selectedServices)}</p>
          <p><strong>Phone:</strong> ${escapeHtml(phone || "Not provided")}</p>
          ${isPhotographyForm
            ? `<p><strong>Photography session:</strong> ${escapeHtml(sessionSetting)}</p>
          <p><strong>Proposed location or area:</strong> ${escapeHtml(sessionSetting === "On location" ? proposedLocation : "Not applicable — in studio")}</p>`
            : `<p><strong>Location:</strong> ${escapeHtml(proposedLocation || "Not provided")}</p>`}
          <p><strong>Business website:</strong> ${escapeHtml(website_url || "Not provided")}</p>
          <p><strong>Timing:</strong> ${escapeHtml(timing || "Not provided")}</p>
          <p><strong>Follow-up:</strong> ${escapeHtml(followupLabel || "No preference")}</p>
          <p><strong>Page:</strong> ${escapeHtml(page || "Unknown")}</p>
          <hr>
          <p><strong>Message:</strong></p>
          <p>${escapeHtml(cleanMessage || "No message provided.").replaceAll("\n", "<br>")}</p>
        `,
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error("Resend error", data);
      // The lead is still safe in the sheet, so tell the visitor it went through.
      return savedToSheet || savedToCrm
        ? res.status(200).json({ success: true })
        : res.status(502).json({ error: "Email delivery failed" });
    }

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("Contact form error", error);
    return savedToSheet || savedToCrm
      ? res.status(200).json({ success: true })
      : res.status(500).json({ error: "Unable to send message" });
  }
}
