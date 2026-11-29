const escape = (value) => value.replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);

export function introOfferEmail({ firstName, business, budget, websiteUrl }) {
  const address = "colonnamedia@gmail.com";
  const heading = `Thank you, ${firstName}!`;
  const intro = `I’m glad you reached out about ${business}. I’ll personally review your website (${websiteUrl}) and the monthly budget you selected (${budget}). Then we can talk through a plan by email.`;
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
    html: `<div style="background:#eef1f7;padding:16px 8px;font:16px/1.55 Arial,Helvetica,sans-serif;color:#202b48">
      <table role="presentation" width="100%" align="center" cellspacing="0" cellpadding="0" style="max-width:600px;margin:auto;background:#fff;border-radius:16px;overflow:hidden">
        <tr><td bgcolor="#ffffff" style="padding:15px 24px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
          <td><img src="https://www.colonnamedia.com/colonna-email-logo.png" alt="Colonna Media" width="135" style="display:block;width:135px;max-width:100%;height:auto"></td>
          <td align="right" style="color:#394565;font:700 13px/1.4 Arial,sans-serif;padding-left:12px">Google Search<br>Launch Offer</td>
        </tr></table></td></tr>
        <tr><td bgcolor="#172449" style="background-color:#172449;background-image:linear-gradient(115deg,#172449,#204593);border-bottom:5px solid #ffd33d;padding:36px 26px">
          <h1 style="margin:0;color:#fff;font:700 40px/1.08 Arial,sans-serif;letter-spacing:-1.2px">${escape(heading)}</h1>
          <p style="margin:12px 0 0;color:#ffda55;font:700 20px/1.35 Arial,sans-serif">Your Google Ads inquiry is in.</p></td></tr>
        <tr><td style="padding:22px 26px 24px;font:16px/1.55 Arial,sans-serif"><p style="margin:0 0 18px">${escape(intro)}</p>${button}</td></tr>
        <tr><td style="padding:24px 26px 12px;border-top:1px solid #dae1ee"><h2 style="margin:0;color:#172449;font:700 24px/1.2 Arial,sans-serif">What happens next</h2></td></tr>
        <tr><td style="padding:0 26px"><table role="presentation" style="border-collapse:collapse;width:100%;font:16px/1.5 Arial,sans-serif;color:#202b48">${rows}</table></td></tr>
        <tr><td style="padding:16px 26px 26px;color:#172449;font:16px/1.5 Arial,sans-serif"><strong>Anthony Colonna</strong><br>Colonna Media</td></tr>
      </table></div>`,
  };
}
