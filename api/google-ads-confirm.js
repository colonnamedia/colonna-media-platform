import { db, check, body, headers, fail } from "../lib/crm/server.js";
import { verifyInterestToken, interestDetails } from "../lib/lead/interest.js";
export default async function handler(req,res) {
  headers(res);
  res.setHeader("Referrer-Policy","no-referrer");
  try {
    if (req.method !== "POST") return res.status(405).json({error:"Method not allowed"});
    const input = body(req);
    const id = verifyInterestToken(input.token);
    if (!id) return res.status(404).json({error:"This link is invalid or expired. Please contact Colonna Media."});
    const client = db();
    const inquiry = check(await client.from("crm_inquiries").select("id,name,business,email,website_url,interest_confirmed_at,confirmation_method,form_id,archived_at").eq("id",id).maybeSingle());
    if (!inquiry || inquiry.archived_at || inquiry.form_id !== "google-ads-offer-inquiry") return res.status(404).json({error:"Inquiry not found."});
    if (input.action === "load") return res.status(200).json({name:inquiry.name,business:inquiry.business,email:inquiry.email,website:inquiry.website_url,method:inquiry.confirmation_method,confirmed:!!inquiry.interest_confirmed_at});
    if (input.action !== "confirm") return res.status(400).json({error:"Invalid action"});
    const details = interestDetails.parse(input.details);
    const result = check(await client.rpc("crm_confirm_ads_interest",{inquiry_id:id,details}));
    if (!result) return res.status(404).json({error:"Inquiry not found."});
    // Existing delivery switches apply; a preview never sends mail.
    if (!result.already_confirmed && process.env.LEAD_DELIVERY_DISABLED !== "true" && process.env.VERCEL_ENV !== "preview" &&
        process.env.GOOGLE_ADS_CONFIRMATION_NOTIFICATION_ENABLED === "true" && process.env.LEAD_AUTOREPLY_FROM && process.env.RESEND_API_KEY) {
      try {
        const mail = await fetch("https://api.resend.com/emails", {
          method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+process.env.RESEND_API_KEY},
          body:JSON.stringify({from:process.env.LEAD_AUTOREPLY_FROM,to:["colonnamedia@gmail.com"],reply_to:inquiry.email,
            subject:"Google Ads interest confirmed — "+inquiry.business,
            text:[inquiry.name,inquiry.business,inquiry.email,"Preferred next step: "+details.method,
              details.phone,details.preferredTime,details.services,details.area,"Review the existing inquiry in your CRM."].filter(Boolean).join("\n")})
        });
        if (!mail.ok) console.error("Interest notification failed",mail.status);
      } catch { console.error("Interest notification failed"); }
    }
    return res.status(200).json(result);
  } catch(e) { return fail(res,e); }
}
