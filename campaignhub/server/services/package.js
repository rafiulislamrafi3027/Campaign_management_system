// =========================================================
// Manager monthly package (Req 24) and what the public can see (Req 26)
// =========================================================
const mongoose = require("mongoose");
const User = require("../models/User");
const Payment = require("../models/Payment");

// One package: price and length can be changed in .env without touching the code
const PACKAGE = {
  name: "Monthly Package",
  price: Number(process.env.PACKAGE_PRICE) || 500, // BDT
  days: Number(process.env.PACKAGE_DAYS) || 30,
};

const DAY = 24 * 60 * 60 * 1000;

function hasActivePackage(user) {
  return !!(user && user.packageExpiresAt && new Date(user.packageExpiresAt) > new Date());
}

// Short summary sent to the browser
function packageInfo(user) {
  const active = hasActivePackage(user);
  const expires = user && user.packageExpiresAt ? new Date(user.packageExpiresAt) : null;
  return {
    ...PACKAGE,
    active,
    expiresAt: expires,
    daysLeft: active ? Math.ceil((expires - Date.now()) / DAY) : 0,
  };
}

// Managers whose package is still running
async function activeManagerIds() {
  const list = await User.find({ role: "manager", status: "approved", packageExpiresAt: { $gt: new Date() } }).select("_id");
  return list.map((u) => u._id);
}

// A campaign stays on the website until the end of its last day.
// After that it is hidden until the manager sends the completion report.
const endCutoff = () => new Date(Date.now() - DAY);
const hasEnded = (campaign) => !!campaign && !!campaign.endDate && new Date(campaign.endDate) < endCutoff();

// Filter for campaigns the public and volunteers may see (Req 26, 39, 41):
// active campaigns, not past their end date, of managers with a running package
async function publicCampaignFilter(extra = {}) {
  return { ...extra, status: "active", endDate: { $gte: endCutoff() }, manager: { $in: await activeManagerIds() } };
}

// Is this campaign visible on the website right now?
async function isPublic(campaign) {
  if (!campaign || campaign.status !== "active" || hasEnded(campaign)) return false;
  const manager = await User.findById(campaign.manager).select("packageExpiresAt status role");
  return !!manager && manager.status === "approved" && hasActivePackage(manager);
}

// Total paid donations per campaign: { campaignId: { raised, donors } }
async function raisedFor(campaignIds) {
  const ids = campaignIds.map((id) => new mongoose.Types.ObjectId(String(id)));
  const rows = await Payment.aggregate([
    { $match: { type: "donation", status: "paid", campaign: { $in: ids } } },
    { $group: { _id: "$campaign", raised: { $sum: "$amount" }, donors: { $sum: 1 } } },
  ]);
  const out = {};
  rows.forEach((r) => (out[String(r._id)] = { raised: r.raised, donors: r.donors }));
  return out;
}

module.exports = { PACKAGE, DAY, hasEnded, hasActivePackage, packageInfo, activeManagerIds, publicCampaignFilter, isPublic, raisedFor };
