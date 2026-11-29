const escape = (value) => value.replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);

export function introOfferEmail({ firstName, business, budget, websiteUrl }) {
  const address = "colonnamedia@gmail.com";
  const heading = `Thanks, ${firstName}! Your request is in.`;
  const intro = `I received your Google Ads inquiry for ${business}. I’ll review ${websiteUrl} and the monthly ad budget you selected (${budget}).`;
  const steps = [
    ["Tell me what you want to promote", "Tap Get started or reply with your priority service and the area you serve. We can handle everything by email, or set up a call if you prefer."],
    ["Confirm the plan and budget", "I’ll check that the offer fits your business and confirm where the ads will send people. You choose your budget and pay Google directly. I suggest starting at $15/day or more, about $450 for 30 days, so we can evaluate the searches your ads attract."],
    ["Launch and run for 30 days", "Setup typically takes about one week. Your free management begins the day your ads go live. I’ll review searches, exclude irrelevant traffic, refine your ads, and check lead tracking. Setup and management are $0 during the offer. Your only cost is Google ad spend."],
    ["Continue or pause", "After 30 days, you can opt in to month-to-month management for $325/month. Otherwise, I’ll pause the campaign until you’re ready to get more leads. Colonna Media handles edits and restarts. Transfer of the introductory setup is excluded."],
  ];
  const link = `mailto:${address}?subject=${encodeURIComponent("Get started with Google Ads for " + business)}&body=${encodeURIComponent("Hi Anthony, I’d like to get started. My priority service is ___ and the area I want to reach is ___.")}`;
  const button = `<a style="display:inline-block;background:#1659dc;color:white;text-decoration:none;border-radius:9px;padding:12px 22px;font-weight:bold" href="${escape(link)}">Get started →</a>`;
  const rows = steps.map(([title, body], i) => `<tr><td style="vertical-align:top;width:34px;padding:14px 8px 12px 0;border-top:1px solid #dee4ed"><b style="display:block;text-align:center;background:#e7efff;color:#184bb8;border-radius:20px">${i+1}</b></td><td style="padding:14px 0 12px;border-top:1px solid #dee4ed"><strong>${title}</strong><br>${body}</td></tr>`).join("");
  return {
    subject: "Your Google Ads launch offer",
    text: [heading, intro, ...steps.map(([title, body], i) => `${i+1}. ${title}\n${body}`), `Get started: ${address}`, "Anthony Colonna\nColonna Media"].join("\n\n"),
    html: `<div style="background:#eef1f7;padding:18px 10px;font:16px/1.5 Arial,sans-serif;color:#202b48"><div style="max-width:600px;margin:auto;background:white;border-radius:16px;overflow:hidden"><div style="background:#171c38;border-bottom:5px solid #ffd33d;padding:18px 24px;color:white;font-weight:bold">Colonna Media</div><div style="padding:20px 24px"><h1 style="margin:0;color:#1659dc;font-size:28px;line-height:1.18">${escape(heading)}</h1><p>${escape(intro)}</p><table role="presentation" style="border-collapse:collapse;width:100%;font:inherit;color:inherit">${rows}</table><p>${button}</p><p>Anthony Colonna<br>Colonna Media</p></div></div></div>`,
  };
}
