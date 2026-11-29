const token = location.hash.slice(1);
const form = document.querySelector("#confirmation");
const status = document.querySelector("#status");
const button = form.querySelector("button");
const fields = form.elements;
const next = {
  email: "We’ll review your business and contact you by email to discuss the campaign and next steps.",
  call: "We’ll review your preferred day and time and contact you to arrange the call. Your call is not booked yet.",
  form: "We’ll review your business profile and contact you by email with the recommended next steps."
};
async function request(action,details) {
  const response = await fetch("/api/google-ads-confirm",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token,action,details})});
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Please try again.");
  return result;
}
function showConfirmed(method) {
  form.hidden = true;
  status.textContent = "Thank you! Your interest is confirmed. " + next[method] + " Nothing is charged or launched until you approve your campaign.";
  status.focus();
}
function update() {
  for (const [method, names] of [["call",["phone","preferredTime"]],["form",["services","area"]]]) {
    const visible = fields.method.value === method;
    document.querySelector("#"+method+"-fields").hidden = !visible;
    for (const name of names) fields[name].required = visible;
  }
}
form.addEventListener("change",update);
form.addEventListener("submit",async event=>{
  event.preventDefault();
  if (!form.reportValidity()) return;
  button.disabled = true;
  try {
    const details = Object.fromEntries(new FormData(form));
    details.authorized = fields.authorized.checked;
    const result = await request("confirm",details);
    showConfirmed(result.method);
  } catch(error) {status.textContent = error.message; button.disabled = false;}
});
async function load() {
try {
  const info = await request("load");
  if (info.confirmed) showConfirmed(info.method);
  else {
    for (const key of ["name","business","email","website"]) document.querySelector("#"+key).textContent = info[key];
    status.textContent = "";
    form.hidden = false;
    update();
  }
} catch(error) {status.textContent = error.message;}
}
load();
