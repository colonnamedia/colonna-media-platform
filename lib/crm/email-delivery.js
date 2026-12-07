const failures = new Set(["email.bounced", "email.failed", "email.suppressed"]);
const accepted = new Set([
  "client_email_accepted", "signed_email_accepted", "billing_email_accepted", "billing_test_email_accepted",
  "followup_email_accepted", "followup_test_email_accepted", "test_email_accepted",
]);
const rejected = new Set(["client_email_failed", "signed_email_failed", "billing_email_failed", "billing_test_email_failed", "followup_email_failed", "followup_test_email_failed", "test_email_failed"]);

export function emailDelivery(event, deliveryEvents = []) {
  if (rejected.has(event.event)) return { status: "failed", label: "Not accepted by email provider", at: event.created_at, reason: "Review the recipient and retry after checking the error." };
  const id = event.details?.provider_id;
  const recipient = event.details?.to?.[0]?.toLowerCase();
  const latest = id && recipient && deliveryEvents
    .filter((item) => item.provider_id === id && item.recipient === recipient)
    .sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at))[0];
  if (!latest) return { status: "accepted", label: "Accepted for delivery · awaiting provider update", at: event.created_at };
  const labels = {
    "email.sent": ["sent", "Sent by email provider"],
    "email.delivered": ["delivered", "Delivered to recipient's mail server"],
    "email.delivery_delayed": ["delayed", "Delivery delayed · provider retrying"],
    "email.bounced": ["bounced", "Bounced · recipient rejected email"],
    "email.failed": ["failed", "Delivery failed"],
    "email.suppressed": ["suppressed", "Suppressed · email not delivered"],
  };
  const [status, label] = labels[latest.event] || ["accepted", "Accepted for delivery"];
  return { status, label, at: latest.occurred_at, reason: latest.reason || "" };
}

export function outgoingEmailEvents(data) {
  return [
    ...(data.agreement_events || []).filter((e) => accepted.has(e.event) || rejected.has(e.event)).map((e) => ({ ...e, kind: "agreement" })),
    ...(data.billing_events || []).filter((e) => accepted.has(e.event) || rejected.has(e.event)).map((e) => ({ ...e, kind: "billing" })),
    ...(data.followup_events || []).filter((e) => accepted.has(e.event) || rejected.has(e.event)).map((e) => ({ ...e, kind: "followup" })),
  ].map((e) => ({ ...e, delivery: emailDelivery(e, data.delivery_events) }))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

export const deliveryNeedsAttention = (status) => failures.has(`email.${status}`) || status === "delayed";

export function activeDeliveryIssues(messages) {
  const seen = new Set();
  return messages.filter((message) => {
    const role = message.event.replace(/_(accepted|failed)$/, "");
    const key = [message.kind, message.entity_id, message.details?.billing_link_id || "", message.details?.service || "", role].join(":");
    if (seen.has(key)) return false;
    seen.add(key);
    return deliveryNeedsAttention(message.delivery.status);
  });
}
