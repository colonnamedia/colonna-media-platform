// Use the same attached checkout for the invitation and the signing handoff.
export function matchingCheckoutURL(agreement, link) {
  if (!agreement.billing_link_id || !link?.active ||
      link.contact_id !== agreement.contact_id || link.job_id !== agreement.job_id ||
      !/^https:\/\/buy\.stripe\.com\/[A-Za-z0-9]+$/.test(link.url)) return "";
  const job = agreement.snapshot.job;
  const matches = job.mode === "recurring"
    ? link.interval === "monthly" && link.amount_cents === job.monthly_cents
    : link.interval === "one-time" && link.amount_cents === agreement.snapshot.total_cents;
  return matches ? link.url : "";
}
