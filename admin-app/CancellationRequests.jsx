import React, { useState } from "react";

function Request({ record, contacts, billingLinks, save }) {
  const [status, setStatus] = useState(record.status);
  const [note, setNote] = useState(record.owner_note || "");
  const contact = contacts.find((c) => c.id === record.contact_id);
  const links = billingLinks.filter((link) => link.contact_id === record.contact_id);
  return <article className="cancel-request-card">
    <div className="cancel-request-head"><h3>{record.business || record.name}</h3><span>{new Date(record.created_at).toLocaleString("en-US", { timeZone: "America/New_York" })}</span></div>
    <p><strong>Requested by:</strong> {record.name} · {record.email}</p>
    <p><strong>Service:</strong> {record.service || "Not specified"}</p>
    {record.details && <p><strong>Client note:</strong> {record.details}</p>}
    <p><strong>CRM match:</strong> {contact ? `${contact.name} (${contact.business || contact.email})` : "No unique account match. Verify identity before changing billing."}</p>
    {links.map((link) => <p key={link.id}><strong>Saved pay link:</strong> {link.label} · {link.interval} · <a href={`https://dashboard.stripe.com/payment_links/${link.stripe_link_id}`} target="_blank" rel="noopener noreferrer">Review in Stripe</a></p>)}
    <p className="muted">Check the signed agreement, customer identity, current subscription, and next invoice in Stripe. A payment link is not proof of an active subscription. Record the final scheduled payment and paid-through date in your note. This screen does not change Stripe billing.</p>
    <label className="field"><span>Review status</span><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="pending">Pending</option><option value="reviewing">Reviewing</option><option value="resolved">Resolved</option></select></label>
    <label className="field"><span>Owner note</span><textarea value={note} maxLength={2000} onChange={(event) => setNote(event.target.value)} placeholder="Agreement clause, subscription ID, next renewal, final payment, paid-through date, and action taken" /></label>
    <button className="primary" onClick={() => save(record.id, status, note)}>Save review</button>
  </article>;
}

export default function CancellationRequests({ records, contacts, billingLinks, save }) {
  return <section className="panel cancel-request-panel"><div className="panel-head"><div><h2>Recurring plan cancellation requests</h2><p>Review every request against its signed agreement and Stripe record before changing billing.</p></div></div>
    {records.length ? records.map((record) => <Request key={record.id} record={record} contacts={contacts} billingLinks={billingLinks} save={save} />) : <p className="attention-empty">No cancellation requests have been recorded.</p>}
  </section>;
}
