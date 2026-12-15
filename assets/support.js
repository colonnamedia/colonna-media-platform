const form = document.querySelector("#support-form");
const topic = form.elements.topic;
const details = document.querySelector("#support-details");
const disclosure = document.querySelector("#cancel-help");
const status = document.querySelector("#support-status");
const submit = form.querySelector("button[type=submit]");
const prompts = {
  technical: "Which page is affected, and what happens when you use it? Include the page link and any error you see.",
  update: "Which page or project should we update? Include the link and describe what you want changed.",
  services: "Which service would you like to add, and what would you like it to accomplish?",
  billing: "Which invoice or charge is this about? Include the invoice number if you have it.",
  other: "How can we help?",
};
function selectTopic() {
  const cancel = topic.value === "cancel";
  details.disabled = cancel;
  details.hidden = cancel;
  disclosure.hidden = !cancel;
  document.querySelector("#message-label").textContent = prompts[topic.value] || "How can we help?";
  status.textContent = "";
}
topic.addEventListener("change", selectTopic);
selectTopic();
let previous = "", requestId;
form.addEventListener("submit", async event => {
  event.preventDefault();
  if (details.disabled || submit.disabled) return;
  const fields = Object.fromEntries(new FormData(form));
  const snapshot = JSON.stringify(fields);
  if (previous !== snapshot) {
    requestId = crypto.randomUUID();
    previous = snapshot;
  }
  submit.disabled = true;
  status.textContent = "Sending your request…";
  try {
    const response = await fetch("/api/support", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...fields, requestId }),
    });
    if (!response.ok || !(await response.json()).received) throw new Error();
    form.reset();
    selectTopic();
    previous = "";
    status.textContent = "Your request was sent to Colonna Media. Anthony can reply to the email address you provided.";
  } catch {
    status.textContent = "We couldn’t confirm delivery. Please try again or use the email link below.";
  } finally {
    submit.disabled = false;
  }
});
