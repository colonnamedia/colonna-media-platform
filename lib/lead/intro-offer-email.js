const escape = (value) => value.replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);

export function introOfferEmail({ firstName, business, confirmationUrl }) {
  const address = "colonnamedia@gmail.com";
  const heading = `Thanks, ${firstName}! Let’s grow your business.`;
  const intro = `Thank you for reaching out to Colonna Media! I’m excited to learn about ${business} and help you reach more customers. Our introductory offer gives service-based and brick-and-mortar businesses a chance to experience professionally managed Google Ads without upfront service fees. Product-based and e-commerce services are coming soon.`;
  const steps = [
    ["Getting to know your business", "We’ll review your website, services, customers and service area to find the right advertising approach."],
    ["Developing your campaign", "We research relevant keywords, write your ads and prepare your campaign. Setup typically takes about a week."],
    ["Reviewing and approving your plan", "We agree on your goals, direction and budget before launch. You pay Google directly; we recommend $15/day or more. Nothing goes live without your approval."],
    ["Launching and managing your ads", "Your first 30 days of management start when ads go live. We monitor searches, exclude irrelevant traffic, refine ads and check lead tracking. Setup and management are $0 during the offer."],
    ["Continue or pause", "After 30 days, opt in to management for $325/month or we pause the campaign. Colonna Media handles edits and restarts; transfer of introductory setup is excluded."],
  ];
  const link = confirmationUrl || `mailto:${address}`;
  const button = `<a style="display:inline-block;background:#1659dc;color:white;text-decoration:none;border-radius:9px;padding:12px 22px;font-weight:bold" href="${escape(link)}">Let’s Get Started →</a>`;
  const rows = steps.map(([title, body], i) => `<tr><td style="vertical-align:top;width:34px;padding:14px 8px 12px 0;border-top:1px solid #dee4ed"><b style="display:block;text-align:center;background:#e7efff;color:#184bb8;border-radius:20px">${i+1}</b></td><td style="padding:14px 0 12px;border-top:1px solid #dee4ed"><strong>${title}</strong><br>${body}</td></tr>`).join("");
  return {
    subject: "Let’s get your business in front of more customers",
    text: [heading, intro, ...steps.map(([title, body], i) => `${i+1}. ${title}\n${body}`), "Choose email, request a call, or complete a business questionnaire. No payment or commitment is required.", `Let’s Get Started: ${link}`, "Anthony Colonna\nColonna Media"].join("\n\n"),
    html: `<div style="background:#eef1f7;padding:18px 10px;font:16px/1.5 Arial,sans-serif;color:#202b48"><div style="max-width:600px;margin:auto;background:white;border-radius:16px;overflow:hidden"><div style="background:#171c38;border-bottom:5px solid #ffd33d;padding:18px 24px;color:white;font-weight:bold">Colonna Media</div><div style="padding:20px 24px"><h1 style="margin:0;color:#1659dc;font-size:28px;line-height:1.18">${escape(heading)}</h1><p>${escape(intro)}</p><table role="presentation" style="border-collapse:collapse;width:100%;font:inherit;color:inherit">${rows}</table><h2>Ready to connect?</h2><p>Choose how you prefer to work with us: email, a call, or a short business questionnaire. We’ll take it from there.</p><p>${button}</p><p>No payment or commitment required.</p><p>Anthony Colonna<br>Colonna Media</p></div></div></div>`,
  };
}
