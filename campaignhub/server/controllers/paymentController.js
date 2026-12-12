const mongoose = require("mongoose");
const Payment = require("../models/Payment");
const Campaign = require("../models/Campaign");
const User = require("../models/User");
const { PACKAGE, DAY, packageInfo, isPublic, raisedFor } = require("../services/package");
const gw = require("../services/paymentGateway");
const { logAction } = require("../services/audit");

function serverError(res, err) {
  console.error(err);
  res.status(500).json({ message: "Server error" });
}
const validId = (id) => mongoose.isValidObjectId(id);
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const MIN_DONATION = 10;
const MAX_DONATION = 500000;

// Website address used in the SSLCommerz return links
function siteUrl(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, "");
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "http").split(",")[0];
  return `${proto}://${req.get("host")}`;
}

// Opens the gateway for a new payment and answers { ref, url }
async function openCheckout(req, res, payment, customer, productName) {
  try {
    const { url, gateway } = await gw.startCheckout(payment, { siteUrl: siteUrl(req), customer, productName });
    payment.gateway = gateway;
    payment.gatewayUrl = gateway === "sslcommerz" ? url : "";
    await payment.save();
    res.status(201).json({ ref: payment.ref, url, gateway });
  } catch (err) {
    payment.status = "failed";
    payment.failReason = err.message;
    await payment.save();
    res.status(503).json({ message: err.message });
  }
}

// =========================================================
// MANAGER - monthly package (Req 24)
// =========================================================

// GET /api/payments/package - package status and the manager's payment history
async function packageStatus(req, res) {
  try {
    const history = await Payment.find({ type: "package", manager: req.user._id, status: { $ne: "pending" } }).sort({ createdAt: -1 }).limit(50);
    res.json({ package: packageInfo(req.user), history });
  } catch (err) {
    serverError(res, err);
  }
}

// POST /api/payments/package - start paying for one month
async function startPackage(req, res) {
  try {
    const payment = await Payment.create({
      type: "package",
      ref: gw.newRef(),
      amount: PACKAGE.price,
      days: PACKAGE.days,
      manager: req.user._id,
    });
    const u = req.user;
    await openCheckout(req, res, payment, { name: u.name, email: u.email, phone: u.phone, address: u.location }, `${PACKAGE.name} (${PACKAGE.days} days)`);
  } catch (err) {
    serverError(res, err);
  }
}

// =========================================================
// PUBLIC - donations (Req 25)
// =========================================================

// POST /api/payments/donate  body: { campaign, amount, donorName, donorEmail, anonymous, message }
async function startDonation(req, res) {
  try {
    const b = req.body || {};
    if (!validId(b.campaign)) return res.status(404).json({ message: "Campaign not found" });
    const campaign = await Campaign.findById(b.campaign);
    if (!(await isPublic(campaign))) return res.status(400).json({ message: "This campaign is not open for donations" });
    if (!campaign.fundraisingGoal) return res.status(400).json({ message: "This campaign is not raising funds" });

    const amount = Math.round(Number(b.amount));
    if (!amount || amount < MIN_DONATION) return res.status(400).json({ message: `The minimum donation is ৳${MIN_DONATION}` });
    if (amount > MAX_DONATION) return res.status(400).json({ message: `The maximum donation is ৳${MAX_DONATION.toLocaleString("en-IN")}` });

    const anonymous = !!b.anonymous;
    const donorName = String(b.donorName || "").trim().slice(0, 80);
    const donorEmail = String(b.donorEmail || "").trim().toLowerCase();
    if (!anonymous && !donorName) return res.status(400).json({ message: "Enter your name or choose to donate anonymously" });
    if (donorEmail && !isEmail(donorEmail)) return res.status(400).json({ message: "Enter a valid email address" });

    const payment = await Payment.create({
      type: "donation",
      ref: gw.newRef(),
      amount,
      campaign: campaign._id,
      donorName,
      donorEmail,
      anonymous,
      message: String(b.message || "").trim().slice(0, 300),
    });
    await openCheckout(req, res, payment, { name: anonymous ? "Anonymous donor" : donorName, email: donorEmail }, `Donation: ${campaign.title}`);
  } catch (err) {
    serverError(res, err);
  }
}

// =========================================================
// PUBLIC - checkout page (pay.html)
// =========================================================
async function findByRef(req, res) {
  const ref = String(req.params.ref || "");
  if (!/^[a-f0-9]{24}$/.test(ref)) {
    res.status(404).json({ message: "Payment not found" });
    return null;
  }
  const payment = await Payment.findOne({ ref });
  if (!payment) res.status(404).json({ message: "Payment not found" });
  return payment;
}

// What the checkout page shows (no private details)
async function checkoutView(p) {
  const campaign = p.campaign ? await Campaign.findById(p.campaign).select("title") : null;
  const manager = p.manager ? await User.findById(p.manager).select("name") : null;
  return {
    ref: p.ref,
    type: p.type,
    amount: p.amount,
    status: p.status,
    method: p.method,
    transactionId: p.transactionId,
    paidAt: p.paidAt,
    title: p.type === "package" ? `${PACKAGE.name} (${p.days} days)` : campaign ? campaign.title : "Donation",
    payer: p.type === "package" ? (manager ? manager.name : "") : p.anonymous ? "Anonymous" : p.donorName,
    campaignId: p.campaign || null,
    periodEnd: p.periodEnd,
    gateway: p.gateway,
    sandbox: gw.isSandbox(),
    gatewayUrl: p.status === "pending" ? p.gatewayUrl || "" : "",
    failReason: p.status === "failed" ? p.failReason || "" : "",
  };
}

// GET /api/payments/checkout/:ref
async function getCheckout(req, res) {
  try {
    const payment = await findByRef(req, res);
    if (payment) res.json({ payment: await checkoutView(payment) });
  } catch (err) {
    serverError(res, err);
  }
}

// Marks a pending payment as paid (only once, even if two requests arrive together),
// then extends the manager's package or records the donation. Returns the payment or null.
async function completePayment(req, payment, { method, transactionId, valId = "" }) {
  const paid = await Payment.findOneAndUpdate(
    { _id: payment._id, status: "pending" },
    { $set: { status: "paid", method, transactionId, valId, paidAt: new Date() } },
    { new: true }
  );
  if (!paid) return null; // already handled

  if (paid.type === "package") {
    const manager = await User.findById(paid.manager);
    // A new month starts today, or at the end of the month already paid for
    const start = manager.packageExpiresAt && manager.packageExpiresAt > new Date() ? manager.packageExpiresAt : new Date();
    const end = new Date(start.getTime() + paid.days * DAY);
    paid.periodStart = start;
    paid.periodEnd = end;
    manager.packageExpiresAt = end;
    await manager.save();
    await paid.save();
    await logAction(req, "payment.package", { type: "Payment", id: paid._id, label: `৳${paid.amount}` }, `${paid.gateway} · ${paid.method} · ${paid.transactionId} · valid until ${end.toDateString()}`, manager);
  } else {
    const campaign = await Campaign.findById(paid.campaign);
    const who = paid.anonymous ? "Anonymous donor" : paid.donorName;
    await logAction(req, "payment.donation", { type: "Campaign", id: paid.campaign, label: campaign ? campaign.title : "Campaign" }, `৳${paid.amount} by ${who} · ${paid.gateway} · ${paid.method} · ${paid.transactionId}`, { name: who, role: "donor" });
  }
  return paid;
}

// POST /api/payments/checkout/:ref/pay  body: { method, account, pin }  (demo checkout only)
async function payCheckout(req, res) {
  try {
    const payment = await findByRef(req, res);
    if (!payment) return;
    if (payment.gateway !== "demo") return res.status(400).json({ message: "This payment is made on the SSLCommerz page" });
    if (payment.status !== "pending") return res.status(400).json({ message: `This payment is already ${payment.status}` });

    // Checks before taking the payment
    if (payment.type === "package") {
      const manager = await User.findById(payment.manager);
      if (!manager || manager.status !== "approved") return res.status(400).json({ message: "This manager account cannot pay right now" });
    } else {
      const campaign = await Campaign.findById(payment.campaign);
      if (!(await isPublic(campaign))) return res.status(400).json({ message: "This campaign is no longer open for donations" });
    }

    const result = gw.verifyDemoPayment(req.body || {});
    if (!result.ok) return res.status(400).json({ message: result.message });

    const paid = await completePayment(req, payment, { method: req.body.method, transactionId: result.transactionId });
    if (!paid) return res.status(400).json({ message: "This payment was already handled" });
    res.json({ message: "Payment successful", payment: await checkoutView(paid) });
  } catch (err) {
    serverError(res, err);
  }
}

// =========================================================
// SSLCOMMERZ return links (Req 37)
// SSLCommerz posts the payer's browser back here. We check the payment with the
// SSLCommerz validation API and then show the result on /pay.html.
// =========================================================
async function sslPayment(req) {
  const ref = String((req.body && req.body.tran_id) || "");
  if (!/^[a-f0-9]{24}$/.test(ref)) return null;
  return Payment.findOne({ ref, gateway: "sslcommerz" });
}

// Validates with SSLCommerz and completes the payment. Returns nothing; the record shows the result.
async function confirmSsl(req, payment) {
  if (payment.status !== "pending") return;
  const valId = String(req.body.val_id || "");
  if (!valId) return;
  const data = await gw.validateSslPayment(valId);
  const problem = gw.checkSslAnswer(payment, data);
  if (problem) {
    await Payment.findOneAndUpdate({ _id: payment._id, status: "pending" }, { $set: { status: "failed", failReason: problem, valId } }, { new: true });
    return;
  }
  await completePayment(req, payment, {
    method: gw.sslMethod(data.card_type),
    transactionId: data.bank_tran_id || valId,
    valId,
  });
}

const backToCheckout = (res, ref) => res.redirect(303, `/pay.html?ref=${encodeURIComponent(ref)}`);

// POST /api/payments/sslcommerz/success
async function sslSuccess(req, res) {
  try {
    const payment = await sslPayment(req);
    if (!payment) return res.redirect(303, "/");
    await confirmSsl(req, payment);
    backToCheckout(res, payment.ref);
  } catch (err) {
    console.error(err);
    const ref = String((req.body && req.body.tran_id) || "");
    /^[a-f0-9]{24}$/.test(ref) ? backToCheckout(res, ref) : res.redirect(303, "/");
  }
}

// POST /api/payments/sslcommerz/fail  and  /cancel
function sslStop(status) {
  return async (req, res) => {
    try {
      const payment = await sslPayment(req);
      if (!payment) return res.redirect(303, "/");
      const reason = status === "failed" ? String(req.body.error || "The payment failed on SSLCommerz").slice(0, 200) : "";
      await Payment.findOneAndUpdate({ _id: payment._id, status: "pending" }, { $set: { status, failReason: reason } }, { new: true });
      backToCheckout(res, payment.ref);
    } catch (err) {
      console.error(err);
      res.redirect(303, "/");
    }
  };
}

// POST /api/payments/sslcommerz/ipn - SSLCommerz's server tells us about a payment
async function sslIpn(req, res) {
  try {
    const payment = await sslPayment(req);
    if (payment) await confirmSsl(req, payment);
    res.send("OK");
  } catch (err) {
    console.error(err);
    res.status(500).send("ERROR");
  }
}

// POST /api/payments/checkout/:ref/cancel
async function cancelCheckout(req, res) {
  try {
    const payment = await findByRef(req, res);
    if (!payment) return;
    const done = await Payment.findOneAndUpdate({ _id: payment._id, status: "pending" }, { $set: { status: "cancelled" } }, { new: true });
    res.json({ message: "Payment cancelled", payment: await checkoutView(done || payment) });
  } catch (err) {
    serverError(res, err);
  }
}

// =========================================================
// MANAGER - donations to own campaign
// =========================================================

// GET /api/payments/campaign/:id
async function campaignDonations(req, res) {
  try {
    if (!validId(req.params.id)) return res.status(404).json({ message: "Campaign not found" });
    const campaign = await Campaign.findOne({ _id: req.params.id, manager: req.user._id });
    if (!campaign) return res.status(404).json({ message: "Campaign not found" });
    const donations = await Payment.find({ type: "donation", campaign: campaign._id, status: "paid" }).sort({ paidAt: -1 });
    const total = donations.reduce((s, d) => s + d.amount, 0);
    res.json({
      goal: campaign.fundraisingGoal,
      total,
      donations: donations.map((d) => ({
        _id: d._id,
        amount: d.amount,
        donor: d.anonymous ? "Anonymous" : d.donorName,
        email: d.anonymous ? "" : d.donorEmail,
        message: d.message,
        method: d.method,
        transactionId: d.transactionId,
        paidAt: d.paidAt,
      })),
    });
  } catch (err) {
    serverError(res, err);
  }
}

// =========================================================
// ADMIN - every payment (Req 24, 25)
// =========================================================

// GET /api/payments/admin
async function adminPayments(req, res) {
  try {
    const payments = await Payment.find({ status: "paid" })
      .populate("manager", "name email organization")
      .populate("campaign", "title")
      .sort({ paidAt: -1 })
      .limit(500);
    const managers = await User.find({ role: "manager", status: { $ne: "removed" } }).select("name email organization packageExpiresAt").sort({ name: 1 });
    const sum = (type) => payments.filter((p) => p.type === type).reduce((s, p) => s + p.amount, 0);
    res.json({
      package: PACKAGE,
      totals: {
        packages: sum("package"),
        donations: sum("donation"),
        packageCount: payments.filter((p) => p.type === "package").length,
        donationCount: payments.filter((p) => p.type === "donation").length,
      },
      managers: managers.map((m) => { const p = packageInfo(m); return { _id: m._id, name: m.name, email: m.email, organization: m.organization, active: p.active, expiresAt: p.expiresAt, daysLeft: p.daysLeft }; }),
      payments: payments.map((p) => ({
        _id: p._id,
        type: p.type,
        amount: p.amount,
        method: p.method,
        gateway: p.gateway,
        transactionId: p.transactionId,
        paidAt: p.paidAt,
        from: p.type === "package" ? (p.manager ? p.manager.name : "Manager") : p.anonymous ? "Anonymous" : p.donorName,
        for: p.type === "package" ? `${PACKAGE.name} (${p.days} days)` : p.campaign ? p.campaign.title : "Campaign",
        periodEnd: p.periodEnd,
      })),
    });
  } catch (err) {
    serverError(res, err);
  }
}

module.exports = { packageStatus, startPackage, startDonation, getCheckout, payCheckout, cancelCheckout, sslSuccess, sslFail: sslStop("failed"), sslCancel: sslStop("cancelled"), sslIpn, campaignDonations, adminPayments, raisedFor };
