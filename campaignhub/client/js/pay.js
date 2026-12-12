// Checkout page (Req 24, 25, 37) - used for the Manager's monthly package and for donations.
// Normally the payer pays on the SSLCommerz page and comes back here to see the result.
// If SSLCommerz is not set up (no keys) this page works as a back-up demo checkout.
const card = document.getElementById("payCard");
const ref = new URLSearchParams(location.search).get("ref") || "";
let payment = null;
let method = "bkash";

const METHOD_INFO = {
  bkash: { label: "bKash", field: "bKash account number", placeholder: "01XXXXXXXXX", pin: "PIN", pinPh: "5-digit PIN" },
  nagad: { label: "Nagad", field: "Nagad account number", placeholder: "01XXXXXXXXX", pin: "PIN", pinPh: "4-digit PIN" },
  card: { label: "Card", field: "Card number", placeholder: "1234 5678 9012 3456", pin: "CVV", pinPh: "3 digits" },
};

// Where to go after paying
function backLink() {
  if (!payment) return { href: "/", text: "Back to home" };
  if (payment.type === "package") return { href: "/manager/package.html", text: "Back to Package & Payments" };
  return { href: `/#campaign-${payment.campaignId}`, text: "Back to the campaign" };
}

async function load() {
  try {
    const data = await api(`/payments/checkout/${encodeURIComponent(ref)}`);
    payment = data.payment;
    draw();
  } catch (err) {
    card.innerHTML = `<div class="pay-result bad">${ICONS.alert}<h2>Payment not found</h2><p>${esc(err.message)}</p><a class="btn btn-light" href="/">Back to home</a></div>`;
  }
}

function summary() {
  return `
    <div class="pay-summary">
      <small>${payment.type === "package" ? "Monthly package" : "Donation to"}</small>
      <strong>${esc(payment.title)}</strong>
      ${payment.payer ? `<span>From: ${esc(payment.payer)}</span>` : ""}
      <div class="pay-amount">${formatMoney(payment.amount)}</div>
    </div>`;
}

function draw() {
  if (payment.status === "paid") return drawPaid();
  if (payment.status !== "pending") {
    const b = backLink();
    const why = payment.failReason ? `<p><small>${esc(payment.failReason)}</small></p>` : "";
    card.innerHTML = `<div class="pay-result bad">${ICONS.x}<h2>Payment ${esc(payment.status)}</h2><p>No money was taken. You can start again.</p>${why}<a class="btn btn-light" href="${b.href}">${b.text}</a></div>`;
    return;
  }
  if (payment.gateway === "sslcommerz") return drawSslPending();
  const m = METHOD_INFO[method];
  card.innerHTML = `
    <div class="test-banner">${ICONS.alert}<span><b>Test mode.</b> This is a demo payment page for the project. No real money is taken. Use any number in the right format.</span></div>
    ${summary()}
    <p class="pay-label">Pay with</p>
    <div class="pay-methods">
      ${Object.entries(METHOD_INFO).map(([k, v]) => `<button type="button" class="pay-method pm-${k} ${k === method ? "on" : ""}" data-m="${k}">${v.label}</button>`).join("")}
    </div>
    <form id="payForm" autocomplete="off">
      <div class="field">
        <label for="acc">${m.field}</label>
        <input id="acc" name="pay-account" inputmode="numeric" autocomplete="off" readonly placeholder="${m.placeholder}" required />
      </div>
      <div class="field">
        <label for="pin">${m.pin}</label>
        <input id="pin" name="pay-pin" type="password" inputmode="numeric" autocomplete="new-password" readonly maxlength="${method === "card" ? 3 : 5}" placeholder="${m.pinPh}" required />
      </div>
      <div id="msg" class="msg"></div>
      <button type="submit" class="btn btn-primary btn-block" id="payBtn">Pay ${formatMoney(payment.amount)}</button>
    </form>
    <button type="button" class="link-like pay-cancel" id="cancelBtn">Cancel payment</button>`;

  card.querySelectorAll("[data-m]").forEach((b) => b.addEventListener("click", () => { method = b.dataset.m; draw(); }));
  card.querySelector("#cancelBtn").addEventListener("click", cancel);
  card.querySelector("#payForm").addEventListener("submit", pay);
  stopAutofill();
  addPasswordToggles(card); // eye icon to show / hide the PIN or CVV
  card.querySelector("#acc").focus();
}

// Stop the browser from filling the saved login email / password into the payment fields:
// the fields stay read-only until the payer clicks them, and anything filled in is cleared.
function stopAutofill() {
  ["#acc", "#pin"].forEach((sel) => {
    const input = card.querySelector(sel);
    const unlock = () => input.removeAttribute("readonly");
    input.addEventListener("focus", unlock);
    input.addEventListener("pointerdown", unlock);
  });
  setTimeout(() => {
    ["#acc", "#pin"].forEach((sel) => {
      const input = card.querySelector(sel);
      if (input && document.activeElement !== input) input.value = "";
    });
  }, 300);
}

async function pay(e) {
  e.preventDefault();
  const btn = card.querySelector("#payBtn");
  const msg = card.querySelector("#msg");
  btn.disabled = true;
  showMessage(msg, "");
  try {
    const data = await api(`/payments/checkout/${encodeURIComponent(ref)}/pay`, {
      method: "POST",
      body: { method, account: card.querySelector("#acc").value, pin: card.querySelector("#pin").value },
    });
    payment = data.payment;
    drawPaid();
  } catch (err) {
    showMessage(msg, err.message);
    btn.disabled = false;
  }
}

async function cancel() {
  try {
    const data = await api(`/payments/checkout/${encodeURIComponent(ref)}/cancel`, { method: "POST" });
    payment = data.payment;
    draw();
  } catch (err) {
    toast(err.message, "error");
  }
}

// An SSLCommerz payment that is not finished yet (e.g. the payer pressed Back)
function drawSslPending() {
  card.innerHTML = `
    ${summary()}
    <p class="pay-label">This payment has not been completed yet.</p>
    ${payment.gatewayUrl ? `<a class="btn btn-primary btn-block" href="${esc(payment.gatewayUrl)}">Continue on SSLCommerz</a>` : ""}
    <button type="button" class="link-like pay-cancel" id="cancelBtn">Cancel payment</button>`;
  card.querySelector("#cancelBtn").addEventListener("click", cancel);
}

function drawPaid() {
  const b = backLink();
  card.innerHTML = `
    <div class="pay-result ok">
      ${ICONS.check}
      <h2>Payment successful</h2>
      <p>${payment.type === "package" ? `Your package is active until <b>${formatDate(payment.periodEnd)}</b>.` : "Thank you for supporting this campaign!"}</p>
      <dl>
        <dt>Amount</dt><dd>${formatMoney(payment.amount)}</dd>
        <dt>Paid with</dt><dd>${PAY_METHOD[payment.method] || payment.method}</dd>
        <dt>Gateway</dt><dd>${payment.gateway === "sslcommerz" ? `SSLCommerz${payment.sandbox ? " (sandbox test)" : ""}` : "Demo checkout (test)"}</dd>
        <dt>Transaction ID</dt><dd><code>${esc(payment.transactionId)}</code></dd>
        <dt>Date</dt><dd>${formatDate(payment.paidAt)}</dd>
      </dl>
      <a class="btn btn-primary" href="${b.href}">${b.text}</a>
    </div>`;
}

load();
