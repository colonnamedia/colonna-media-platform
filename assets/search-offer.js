import { leadAttribution, submissionKey } from "./lead-attribution.js";
import { searchOffers } from "../lib/lead/search-offer.js";

const form = document.querySelector("#ads-inquiry");
const fields = form.elements;
const button = form.querySelector("button");
const status = document.querySelector("#form-status");
function updateReview() {
  const offer = searchOffers[fields.offer.value];
  document.querySelector("#offer-summary").textContent = offer?.terms || "Choose a service above to review the pricing and account details.";
  fields.ack.checked = false;
}
function updatePhone() {
  fields.phone.required = fields.followup.value === "call";
  fields.phone.closest(".field").hidden = !fields.phone.required;
  fields.phone.disabled = !fields.phone.required;
  fields.phone.labels[0].textContent = fields.phone.required ? "Phone *" : "Phone";
}
fields.offer.addEventListener("change", updateReview);
fields.followup.addEventListener("change", updatePhone);
updateReview();
updatePhone();
button.disabled = false;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (button.disabled || !form.reportValidity()) return;
  button.disabled = true;
  status.textContent = "Sending your inquiry…";
  const data = Object.fromEntries(new FormData(form));
  try {
    const response = await fetch("/api/send-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...data, services: ["google-ads"], attribution: leadAttribution("google-ads-offer-inquiry", ["google-ads"]),
        submission_key: submissionKey(form),
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error("Submission failed");
  } catch {
    status.textContent = "Your inquiry could not be confirmed. Please try again.";
    button.disabled = false;
    return;
  }
  form.hidden = true;
  status.textContent = "Thank you. Anthony received your Google Ads inquiry and will follow up using your preferred contact method.";
  status.focus();
  window.gtag?.("event", "generate_lead", { form_id: "google-ads-offer-inquiry", offer: data.offer });
  window.gtag?.("event", "conversion", {
    send_to: "AW-18441272783/LF1DCJqMnbEdEM_7vdlE",
    value: 325,
    currency: "USD",
  });
});
