import { effectiveJobStatus, nyDate } from "./domain.js";

function daysSinceInNewYork(timestamp, today) {
  const sent = new Date(timestamp);
  if (Number.isNaN(sent.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(sent);
  const date = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const sentDay = `${date.year}-${date.month}-${date.day}`;
  const elapsed = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${sentDay}T00:00:00Z`)) / 86400000;
  return Number.isFinite(elapsed) ? elapsed : null;
}

// A task is based on an existing agreement or payment link, not an assumption
// that every active job needs an agreement or that an unrecorded charge failed.
export function jobAttention(data, today = nyDate()) {
  const needsAction = [];
  const waiting = [];
  for (const job of data.jobs) {
    if (!["active", "planned"].includes(effectiveJobStatus(job, today))) continue;
    const contact = data.contacts.find((c) => c.id === job.contact_id);
    if (!contact || contact.archived_at) continue;
    const agreements = data.agreements
      .filter((a) => a.job_id === job.id && a.status !== "revoked")
      .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
    const agreement = agreements[0];
    const link = data.billing_links.find((p) => p.id === agreement?.billing_link_id);
    const standaloneLink = data.billing_links.find((p) => p.job_id === job.id && p.active);
    const base = { job, contact, agreement, link: link || standaloneLink };

    if (agreement?.status === "draft") {
      if (!agreement.billing_link_id || !link?.active) {
        needsAction.push({ ...base, kind: "attach-link", title: "Finish agreement and payment setup", detail: "Attach an active Stripe link to a new agreement draft before sending.", action: "Review agreement" });
      } else {
        needsAction.push({ ...base, kind: "review-agreement", title: agreement.terms_reviewed ? "Send agreement and payment link" : "Review agreement, then send", detail: agreement.terms_reviewed ? "Review the client invitation. Stripe checkout follows signing." : "Check the wording and dates, then review the client invitation. Stripe checkout follows signing.", action: agreement.terms_reviewed ? "Review invitation" : "Review agreement" });
      }
    } else if (agreement?.status === "issued") {
      const sent = data.agreement_events.find((e) => e.entity_id === agreement.id && e.event === "client_email_accepted");
      const daysWaiting = sent?.created_at ? daysSinceInNewYork(sent.created_at, today) : null;
      if (sent && daysWaiting !== null && daysWaiting >= 3) {
        needsAction.push({ ...base, kind: "unsigned-agreement-follow-up", title: "Review unsigned agreement", detail: "The client invitation was accepted for delivery at least three days ago, and no signature is recorded. Review any client reply and the agreed service and billing timing before following up. This task does not send an email.", action: "View agreement" });
      } else {
        (sent ? waiting : needsAction).push({ ...base, kind: sent ? "await-signature" : "send-invitation", title: sent ? "Awaiting client signature" : "Finish sending agreement", detail: sent ? "Invitation accepted for delivery; the client has not signed yet." : "Signing link created, but no client email is recorded as accepted for delivery.", action: sent ? "View agreement" : "Review invitation" });
      }
    } else if (agreement?.status === "signed" && link?.active && !data.payments.some((p) => p.job_id === job.id)) {
      needsAction.push({ ...base, kind: "verify-payment", title: "Check initial payment in Stripe", detail: "Agreement signed and checkout offered. No payment is recorded in the CRM; verify Stripe before recording one.", action: "Open client profile" });
    } else if (!agreement && standaloneLink && !data.billing_events.some((e) => e.details?.billing_link_id === standaloneLink.id && e.event === "billing_email_accepted")) {
      needsAction.push({ ...base, kind: "send-payment-link", title: "Review payment link", detail: "Active Stripe link saved; no client billing email is recorded as accepted for delivery.", action: "Open client profile" });
    }
  }
  return { needsAction, waiting };
}
