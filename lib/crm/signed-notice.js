import { agreementMail, mailFingerprint } from "./agreement-mail.js";
import { audit, check } from "./server.js";

// A specific owner-approved draft is required for each agreement. A signature
// remains valid even if the mail provider is temporarily unavailable.
export async function sendApprovedSignedNotice(client, agreement, fetcher = fetch) {
  const draft = agreementMail(agreement, "signed");
  const fingerprint = mailFingerprint(draft);
  const approvals = check(await client.from("crm_events").select("id,details")
    .eq("entity", "agreement").eq("entity_id", agreement.id).eq("event", "signed_notice_approved").limit(1));
  if (!approvals.some((event) => event.details?.fingerprint === fingerprint)) return false;
  if (process.env.VERCEL_ENV !== "production" || !process.env.RESEND_API_KEY) return false;
  const previous = check(await client.from("crm_events").select("id")
    .eq("entity", "agreement").eq("entity_id", agreement.id).eq("event", "signed_email_accepted").limit(1));
  if (previous.length) return false;
  let sent;
  try { sent = await fetcher("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `agreement-signed-${agreement.id}-${fingerprint}` },
    body: JSON.stringify({ ...draft, bcc: undefined }),
  }); } catch {
    await audit(client, "agreement", agreement.id, "signed_email_failed", "signed-notice", { to: draft.to });
    throw Error("Signed notice email provider could not be reached");
  }
  const result = await sent.json().catch(() => ({}));
  if (!sent.ok || !result.id) {
    await audit(client, "agreement", agreement.id, "signed_email_failed", "signed-notice", { to: draft.to, provider_status: sent.status });
    throw Error("Signed notice email provider did not accept delivery");
  }
  await audit(client, "agreement", agreement.id, "signed_email_accepted", "signed-notice", { provider_id: result.id, to: draft.to, bcc: draft.bcc });
  return true;
}
