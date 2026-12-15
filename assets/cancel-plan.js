const form = document.getElementById("cancel-form");
const status = document.getElementById("cancel-status");
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  status.className = "";
  status.textContent = "Submitting your request…";
  try {
    const fields = Object.fromEntries(new FormData(form));
    const response = await fetch("/api/cancel-plan", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fields),
    });
    if (!response.ok) throw new Error("We could not save your request. Please email colonnamedia@gmail.com instead.");
    form.reset();
    status.className = "success";
    status.textContent = "Your request was recorded. We will review your agreement and follow up about the billing date and service end date.";
  } catch (error) {
    status.className = "error";
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
