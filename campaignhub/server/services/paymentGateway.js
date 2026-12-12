// =========================================================
// Payment gateway (Req 24, 25, 37)
//
// Main gateway: SSLCommerz (https://developer.sslcommerz.com)
//   1. We ask SSLCommerz for a payment session and send the payer to its checkout
//      page, where they pay with bKash, Nagad, Rocket or a card.
//   2. SSLCommerz sends the payer back to our success / fail / cancel link.
//   3. We never trust what the browser sends: we ask SSLCommerz's validation API
//      whether the payment is really VALID and the amount is right.
//
// Back-up: a small demo checkout page (/pay.html). It is used only when the
// SSLCommerz keys are not set in .env, or when SSLCommerz cannot be reached,
// so the project still works offline. Set PAYMENT_DEMO_FALLBACK=false to turn
// it off when using a real (live) SSLCommerz store.
//
// .env settings:
//   SSLCZ_STORE_ID, SSLCZ_STORE_PASSWORD  - from the SSLCommerz sandbox email
//   SSLCZ_LIVE=true                        - only for a real merchant account
//   PUBLIC_URL                             - website address, e.g. https://campaignhub-fvx9.onrender.com
// =========================================================
const crypto = require("crypto");

const METHODS = ["bkash", "nagad", "card"];
const TIMEOUT_MS = 15000;

function ssl() {
  const live = process.env.SSLCZ_LIVE === "true";
  return {
    storeId: process.env.SSLCZ_STORE_ID || "",
    storePass: process.env.SSLCZ_STORE_PASSWORD || "",
    live,
    base: (process.env.SSLCZ_BASE_URL || (live ? "https://securepay.sslcommerz.com" : "https://sandbox.sslcommerz.com")).replace(/\/$/, ""),
  };
}
const sslEnabled = () => !!(ssl().storeId && ssl().storePass);
const demoAllowed = () => process.env.PAYMENT_DEMO_FALLBACK !== "false";

async function fetchWithTimeout(url, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Step 1: ask SSLCommerz for a checkout page. Returns the page link.
async function createSslSession(payment, { siteUrl, customer, productName }) {
  const s = ssl();
  const api = `${siteUrl}/api/payments/sslcommerz`;
  const form = new URLSearchParams({
    store_id: s.storeId,
    store_passwd: s.storePass,
    total_amount: String(payment.amount),
    currency: "BDT",
    tran_id: payment.ref,
    success_url: `${api}/success`,
    fail_url: `${api}/fail`,
    cancel_url: `${api}/cancel`,
    ipn_url: `${api}/ipn`,
    product_name: productName.slice(0, 100),
    product_category: payment.type === "package" ? "Subscription" : "Donation",
    product_profile: "non-physical-goods",
    shipping_method: "NO",
    num_of_item: "1",
    cus_name: (customer.name || "CampaignHub user").slice(0, 50),
    cus_email: customer.email || "donor@campaignhub.app",
    cus_phone: customer.phone || "01700000000",
    cus_add1: customer.address || "Dhaka",
    cus_city: "Dhaka",
    cus_postcode: "1000",
    cus_country: "Bangladesh",
    value_a: payment.type,
  });
  const res = await fetchWithTimeout(`${s.base}/gwprocess/v4/api.php`, { method: "POST", body: form });
  const data = await res.json().catch(() => ({}));
  if (data.status !== "SUCCESS" || !data.GatewayPageURL) {
    throw new Error(`SSLCommerz: ${data.failedreason || `could not start the payment (HTTP ${res.status})`}`);
  }
  return data.GatewayPageURL;
}

// Where the payer goes to pay. Returns { url, gateway }.
async function startCheckout(payment, info) {
  if (sslEnabled()) {
    try {
      return { url: await createSslSession(payment, info), gateway: "sslcommerz" };
    } catch (err) {
      console.error("SSLCommerz session failed:", err.message);
      if (!demoAllowed()) throw new Error("The payment gateway is not available right now. Please try again later.");
    }
  } else if (!demoAllowed()) {
    throw new Error("Online payment is not set up on the server");
  }
  return { url: `/pay.html?ref=${encodeURIComponent(payment.ref)}`, gateway: "demo" };
}

// Step 3: ask SSLCommerz whether a payment is real. Returns the validation answer.
async function validateSslPayment(valId) {
  const s = ssl();
  const q = new URLSearchParams({ val_id: valId, store_id: s.storeId, store_passwd: s.storePass, format: "json", v: "1" });
  const res = await fetchWithTimeout(`${s.base}/validator/api/validationserverAPI.php?${q}`);
  return res.json();
}

// Checks the validation answer against our own payment record
function checkSslAnswer(payment, data) {
  if (!data || !["VALID", "VALIDATED"].includes(data.status)) return `Payment was not completed (${(data && data.status) || "no answer"})`;
  if (data.tran_id !== payment.ref) return "The payment reference does not match";
  const paid = Number(data.currency_type === "BDT" ? data.currency_amount || data.amount : data.amount);
  if (!(Math.abs(paid - payment.amount) < 0.01)) return "The paid amount does not match";
  return null;
}

// "BKASH-BKash" -> bkash, "VISA-Dutch Bangla" -> card, others -> other
function sslMethod(cardType = "") {
  const t = String(cardType).toUpperCase();
  if (t.includes("BKASH")) return "bkash";
  if (t.includes("NAGAD")) return "nagad";
  if (/VISA|MASTER|AMEX|CARD|UNIONPAY|DBBL|NEXUS/.test(t)) return "card";
  return "other";
}

// ---------- Demo checkout (back-up only) ----------
// Checks the details typed on /pay.html. Returns { ok, transactionId } or { ok: false, message }.
function verifyDemoPayment({ method, account, pin }) {
  if (!METHODS.includes(method)) return { ok: false, message: "Choose bKash, Nagad or card" };
  const acc = String(account || "").replace(/[\s-]/g, "");
  if (method === "card") {
    if (!/^\d{16}$/.test(acc)) return { ok: false, message: "Enter a 16-digit card number" };
    if (!/^\d{3}$/.test(String(pin || ""))) return { ok: false, message: "Enter the 3-digit CVV" };
  } else {
    if (!/^01[3-9]\d{8}$/.test(acc)) return { ok: false, message: "Enter a valid 11-digit mobile number (01XXXXXXXXX)" };
    if (!/^\d{4,5}$/.test(String(pin || ""))) return { ok: false, message: "Enter the 4 or 5-digit PIN" };
  }
  const transactionId = `TEST${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  return { ok: true, transactionId };
}

const newRef = () => crypto.randomBytes(12).toString("hex");

module.exports = { METHODS, startCheckout, validateSslPayment, checkSslAnswer, sslMethod, verifyDemoPayment, newRef, sslEnabled, isSandbox: () => !ssl().live };
