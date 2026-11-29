const escape = (value) => value.replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);

export function introOfferEmail({ firstName, business, budget }) {
  const address = "colonnamedia@gmail.com";
  const subject = "Your Google Ads launch offer";
  const heading = `Thanks, ${firstName}! Your request is in.`;
  const paragraphs = [
    `I received your inquiry for ${business}. We can handle setup by email. If you’d prefer a call, just let me know.`,
    "I’ll confirm your service area, what you want to advertise, and your budget with you before anything runs. Setup typically takes about a week. Once your ads go live, I’ll manage your Google Search campaign for 30 days at no service charge.",
    `During the offer, your only cost is the ad spend you pay directly to Google. Your monthly budget selection: ${budget}. I recommend starting at $15/day or more, about $450 for 30 days, so we can see which searches bring in inquiries and adjust from there.`,
    "After 30 days, you can continue month-to-month for $325/month. If you don’t opt in, I’ll pause the campaign until you’re ready to get more leads. Colonna Media manages the introductory setup and retains control of edits and restarts.",
    "Ready to get started? Reply to this email or use the button below to tell me which service you’d like to advertise first.",
  ];
  const link = `mailto:${address}?subject=${encodeURIComponent("Get started with Google Ads for " + business)}&body=${encodeURIComponent("Hi Anthony, I’d like to get started. The service I want to advertise first is ")}`;
  const signature = "Anthony Colonna\nColonna Media";
  return {
    subject,
    text: [heading, ...paragraphs, `Get started: ${address}`, signature].join("\n\n"),
    html: `<div style="background:#eef1f7;padding:24px 12px;font:16px/1.55 Arial,sans-serif;color:#202b48"><div style="max-width:590px;margin:auto;background:white;border-radius:16px;overflow:hidden"><div style="background:#171c38;border-bottom:5px solid #ffd33d;padding:18px 28px;color:white;font-weight:bold">Colonna Media</div><div style="padding:24px 28px"><h1 style="font-size:29px;line-height:1.15;color:#1659dc">${escape(heading)}</h1>${paragraphs.map(p => `<p>${escape(p)}</p>`).join("")}<a href="${escape(link)}" style="display:inline-block;padding:12px 22px;background:#1659dc;color:#fff;border-radius:9px;font-weight:bold;text-decoration:none">Get started →</a><p>Anthony Colonna<br>Colonna Media</p></div></div></div>`,
  };
}
