const form = document.querySelector("#lookup-form");
const status = document.querySelector("#billing-status");
const list = document.querySelector("#plan-list");
const date = seconds => new Intl.DateTimeFormat("en-US", {dateStyle:"long",timeZone:"America/New_York"}).format(seconds*1000);
let session;

async function call(action, fields) {
  const response = await fetch("/api/billing-access", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,session,...fields})});
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Unable to load your plan. Use the manual review form below.");
  return data;
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    await call("request",{email:new FormData(form).get("email")});
    status.textContent = "Check your inbox for your private link. It expires in 15 minutes.";
  } catch(error) { status.textContent = error.message; }
  finally { button.disabled = false; }
});

function display(plan) {
  const card = document.createElement("section");
  const name = document.createElement("h3");
  name.textContent = plan.name;
  const summary = document.createElement("p");
  card.append(name,summary);
  if (plan.scheduled) {
    summary.textContent = "Cancellation scheduled. Your service ends on " + date(plan.end) + ".";
  } else {
    summary.textContent = "Your final scheduled renewal is " + date(plan.renewal) + ". Service ends on " + date(plan.end) + ".";
    const confirm = document.createElement("button");
    confirm.className = "btn btn-green";
    confirm.textContent = "Confirm cancellation of " + plan.name;
    confirm.addEventListener("click", async () => {
      confirm.disabled = true;
      try {
        await call("confirm", {id:plan.id,end:plan.end,renewal:plan.renewal});
        summary.textContent = "Cancellation scheduled. " + summary.textContent;
        confirm.remove();
      } catch(error) { status.textContent = error.message; confirm.disabled = false; }
    });
    card.append(confirm);
  }
  list.append(card);
}

async function openLink() {
  const token = location.hash.slice(1);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return;
  history.replaceState(null,"",location.pathname);
  status.textContent = "Checking your private link…";
  try {
    ({session} = await call("verify",{token}));
    const {plans} = await call("plans",{});
    status.textContent = plans.length ? "Choose the plan you want to review." : "No eligible plan was found. Use the request form below and Anthony will review it.";
    plans.forEach(display);
  } catch(error) { status.textContent = error.message; }
}
async function initialize() {
  const hasLink = /^[A-Za-z0-9_-]{43}$/.test(location.hash.slice(1));
  if (!hasLink) {
    try {
      const response = await fetch("/api/billing-access");
      if (!response.ok || !(await response.json()).available) return;
    } catch { return; }
  }
  document.querySelector("#lookup-card").hidden = false;
  await openLink();
}
initialize();
