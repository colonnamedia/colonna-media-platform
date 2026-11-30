const escape = (value) => value.replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);

export function introOfferEmail({ firstName, business, budget, websiteUrl }) {
  const address = "colonnamedia@gmail.com";
  const heading = `Thank you, ${firstName}!`;
  const intro = `I’m glad you reached out about ${business}. I’ll review ${websiteUrl} and follow up to confirm which services you want to promote and where you want more leads. You can reply here anytime.`;
  const steps = [
    ["I’ll follow up", "We’ll confirm your service area and what a good inquiry looks like for your business. We can do this by email or arrange a call if that’s easier."],
    ["Sign in and confirm your budget", `I’ll set up your introductory account and invite you to sign in with your own Google login to add billing. You selected ${budget} per month. You pay Google directly. I suggest starting at $15/day or more, about $450 for 30 days.`],
    ["Launch and run for 30 days", "Setup typically takes about one week. Your free management begins the day your ads go live. I’ll review searches, exclude irrelevant traffic, refine your ads, and check lead tracking. Setup and management are $0 during the offer. Your only cost is Google ad spend."],
    ["Continue or pause", "After 30 days, you can opt in to month-to-month management for $325/month. Otherwise, I’ll pause the campaign until you’re ready to get more leads. Colonna Media handles edits and restarts. Transfer of the introductory setup is excluded."],
  ];
  const training = "Anthony Colonna completed Google’s Get started using Google Analytics course.";
  const clients = "Our portfolio includes work with Nemacolin, Cardello Lighting & Electric Supply, Lucid Juice, and MASRATH Magazine.";
  const report = "After your first 30 days and each month you continue, I’ll send a report with ad spend, clicks, tracked calls and forms, and cost per tracked inquiry. I’ll explain which searches produced inquiries and what I recommend changing next.";
  const link = `mailto:${address}?subject=${encodeURIComponent("Get started with Google Ads for " + business)}&body=${encodeURIComponent("Hi Anthony, I’d like to get started. My priority service is ___ and the area I want to reach is ___.")}`;
  const button = `<a style="display:inline-block;background:#1659dc;color:white;text-decoration:none;border-radius:999px;padding:12px 22px;font-weight:bold" href="${escape(link)}">Get started →</a>`;
  const rows = steps.map(([title, body], i) => `<tr><td style="vertical-align:top;width:34px;padding:14px 8px 12px 0;border-top:1px solid #dee4ed"><b style="display:block;text-align:center;background:#e7efff;color:#184bb8;border-radius:20px">${i+1}</b></td><td style="padding:14px 0 12px;border-top:1px solid #dee4ed"><strong>${title}</strong><br>${escape(body)}</td></tr>`).join("");
  return {
    subject: "Your Google Ads launch offer",
    text: [heading, intro, ...steps.map(([title, body], i) => `${i+1}. ${title}\n${body}`), report, training, clients, "Our client portfolio: https://www.colonnamedia.com/clients", `See a sample report: https://www.colonnamedia.com/google-ads-launch-offer#monthly-report`, `Get started: ${address}`, "Anthony Colonna\nColonna Media"].join("\n\n"),
    html: `<div style="background:#eef1f7;padding:16px 8px;font:16px/1.55 Arial,Helvetica,sans-serif;color:#202b48">
      <table role="presentation" width="100%" align="center" cellspacing="0" cellpadding="0" style="max-width:600px;margin:auto;background:#fff;border-radius:24px;overflow:hidden;border-spacing:0">
        <tr><td bgcolor="#ffffff" style="padding:15px 24px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
          <td><img src="https://www.colonnamedia.com/colonna-email-logo.png" alt="Colonna Media" width="135" style="display:block;width:135px;max-width:100%;height:auto"></td>
          <td align="right" style="color:#394565;font:700 13px/1.4 Arial,sans-serif;padding-left:12px">Google Search<br>Launch Offer</td>
        </tr></table></td></tr>
        <tr><td bgcolor="#172449" style="background-color:#172449;background-image:linear-gradient(115deg,#172449,#204593);border-radius:20px;border-bottom:5px solid #ffd33d;padding:36px 26px">
          <h1 style="margin:0;color:#fff;font:700 40px/1.08 Arial,sans-serif;letter-spacing:-1.2px">${escape(heading)}</h1>
          <p style="margin:12px 0 0;color:#ffda55;font:700 20px/1.35 Arial,sans-serif">Your Google Ads inquiry is in.</p></td></tr>
        <tr><td style="padding:14px 12px 0"><div style="background:#f4f7fe;border:1px solid #dbe4f2;border-radius:18px;padding:22px;font:16px/1.55 Arial,sans-serif"><p style="margin:0 0 18px">${escape(intro)}</p>${button}</div></td></tr>
        <tr><td style="padding:24px 26px 12px;border-top:1px solid #dae1ee"><h2 style="margin:0;color:#172449;font:700 24px/1.2 Arial,sans-serif">What happens next</h2></td></tr>
        <tr><td style="padding:0 26px"><table role="presentation" style="border-collapse:collapse;width:100%;font:16px/1.5 Arial,sans-serif;color:#202b48">${rows}</table></td></tr>
        <tr><td style="padding:18px 24px"><h2 style="margin:0;color:#172449;font:700 23px/1.2 Arial,sans-serif">Your monthly report</h2><p>${report}</p><p>${training}</p><a href="https://www.colonnamedia.com/google-ads-launch-offer#monthly-report"><img src="https://www.colonnamedia.com/search-report-first-30-days.png" width="550" alt="Illustrative first 30 days: $450 spent, 14 tracked leads, $32.14 per lead. With $150 per 10-day period, leads rose from 3 to 5 to 6 and cost per lead fell from $50 to $25." style="display:block;width:100%;max-width:550px;height:auto;border:0;border-radius:16px"></a></td></tr>
        <tr><td style="padding:8px 26px 18px"><strong>Businesses we’ve worked with</strong><p>${escape(clients)}</p><a style="color:#1659dc" href="https://www.colonnamedia.com/clients">View our client portfolio →</a></td></tr>
        <tr><td style="padding:16px 26px 26px;color:#172449;font:16px/1.5 Arial,sans-serif"><strong>Anthony Colonna</strong><br>Colonna Media</td></tr>
      </table></div>`,
  };
}
