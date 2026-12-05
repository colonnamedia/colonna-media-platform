import { createHash } from "node:crypto";
import { FOLLOWUP_FROM } from "./followup-mail.js";
import { OWNER_EMAIL } from "./server.js";
import { money } from "./domain.js";

const escape = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export function billingMail(contact, link, kind) {
  if (!["test", "client"].includes(kind)) throw Error("Unknown billing email");
  const firstName = String(contact.name || "").trim().split(/\s+/)[0] || "there";
  const subject = `${kind === "test" ? "TEST — " : ""}${contact.business || contact.name} | Payment link for ${link.label}`;
  const amount = `${money(link.amount_cents)}${link.interval === "monthly" ? " per month" : ""}`;
  const lines = [
    `Hi ${firstName},`,
    `Here is the secure Stripe payment link for ${link.label}: ${amount}.`,
    `Review the details and complete payment here: ${link.url}`,
    link.interval === "monthly" ? "The first payment is collected when you complete checkout. Stripe will then bill the authorized payment method monthly under the terms shown at checkout and in our agreement." : "Please review the amount and terms shown at checkout before paying.",
    `If anything looks different from what we discussed, please reply before paying and I’ll take a look.`,
    `Thank you,\nAnthony\nColonna Media LLC`,
  ];
  const text = `${kind === "test" ? `TEST ONLY — prepared for ${contact.name} <${contact.email}>. No client email was sent.\n\n` : ""}${lines.join("\n\n")}`;
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:0;background:#f3f5fb;font-family:Arial,Helvetica,sans-serif;color:#171c38"><table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#f3f5fb"><tr><td align="center" style="padding:28px 16px"><table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;background:#fff;border-radius:20px;overflow:hidden;border:1px solid #e0e5f0"><tr><td style="background:#1659dc;padding:22px 30px"><img src="https://www.colonnamedia.com/colonna-email-logo.png" width="190" alt="Colonna Media" style="display:block;max-width:100%;height:auto;background:#fff;border-radius:10px;padding:7px"></td></tr>${kind === "test" ? `<tr><td style="background:#fff5c9;padding:12px 30px;font-size:14px;font-weight:bold">TEST ONLY · Client not emailed</td></tr>` : ""}<tr><td style="padding:34px 30px"><p style="margin:0 0 10px;color:#1659dc;font-size:12px;font-weight:bold;letter-spacing:2px;text-transform:uppercase">A note from Anthony</p><h1 style="margin:0 0 25px;font-size:28px;line-height:1.2">${escape(link.label)}</h1><p style="font-size:16px;line-height:1.6">Hi ${escape(firstName)},</p><p style="font-size:16px;line-height:1.6">Here is the secure Stripe payment link for ${escape(link.label)}: <strong>${escape(amount)}</strong>.</p><p style="font-size:16px;line-height:1.6">Review the details and complete payment using the button below.</p><p style="margin:28px 0"><a href="${escape(link.url)}" style="display:inline-block;background:#f02e52;color:#fff;text-decoration:none;font-size:15px;font-weight:bold;padding:15px 23px;border-radius:30px">Review and pay securely</a></p><p style="font-size:13px;line-height:1.5;overflow-wrap:anywhere">${escape(link.url)}</p><p style="font-size:16px;line-height:1.6">${link.interval === "monthly" ? "The first payment is collected when you complete checkout. Stripe will then bill the authorized payment method monthly under the terms shown at checkout and in our agreement." : "Please review the amount and terms shown at checkout before paying."}</p><p style="font-size:16px;line-height:1.6">If anything looks different from what we discussed, please reply before paying and I’ll take a look.</p><p style="font-size:16px;line-height:1.6">Thank you,<br>Anthony<br>Colonna Media LLC</p></td></tr><tr><td style="padding:18px 30px 26px;border-top:1px solid #e8ebf2;color:#646d82;font-size:12px;line-height:1.5">Colonna Media LLC · Pittsburgh, PA<br><a href="https://www.colonnamedia.com" style="color:#1659dc">colonnamedia.com</a> · <a href="mailto:${OWNER_EMAIL}" style="color:#1659dc">${OWNER_EMAIL}</a></td></tr></table></td></tr></table></body></html>`;
  return { from: FOLLOWUP_FROM, to: [kind === "test" ? OWNER_EMAIL : contact.email], bcc: kind === "client" ? [OWNER_EMAIL] : [], reply_to: OWNER_EMAIL, subject, text, html };
}

export const billingFingerprint = (draft) => createHash("sha256").update(JSON.stringify(draft)).digest("hex");
