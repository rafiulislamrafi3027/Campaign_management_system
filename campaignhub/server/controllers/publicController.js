// =========================================================
// Public website (landing page, no login) - Req 23, 25, 26
// Only active campaigns of managers with a running package are shown.
// =========================================================
const mongoose = require("mongoose");
const Campaign = require("../models/Campaign");
const Task = require("../models/Task");
const User = require("../models/User");
const Application = require("../models/Application");
const Payment = require("../models/Payment");
const { PACKAGE, publicCampaignFilter, isPublic, raisedFor } = require("../services/package");

function serverError(res, err) {
  console.error(err);
  res.status(500).json({ message: "Server error" });
}

// Only the fields the public may see
function publicCampaign(c, money = {}, extra = {}) {
  return {
    _id: c._id,
    title: c.title,
    description: c.description,
    category: c.category,
    location: c.location,
    startDate: c.startDate,
    endDate: c.endDate,
    beneficiaries: c.beneficiaries,
    volunteersNeeded: c.volunteersNeeded,
    requiredSkills: c.requiredSkills,
    organization: c.manager ? c.manager.organization || c.manager.name : "",
    fundraisingGoal: c.fundraisingGoal || 0,
    raised: money.raised || 0,
    donors: money.donors || 0,
    ...extra,
  };
}

// GET /api/public/stats
async function stats(req, res) {
  try {
    let [live, completed, volunteers, raisedRows] = await Promise.all([
      Campaign.countDocuments(await publicCampaignFilter()),
      Campaign.find({ status: "completed" }).select("completionReport"),
      User.countDocuments({ role: "volunteer", status: "approved" }),
      Payment.aggregate([{ $match: { type: "donation", status: "paid" } }, { $group: { _id: null, total: { $sum: "$amount" } } }]),
    ]);
    // Only campaigns with a completion report count as proven work (Req 33)
    completed = completed.filter(hasReport);
    const helped = completed.reduce((s, c) => s + ((c.completionReport && c.completionReport.beneficiariesReached) || 0), 0);
    res.json({
      liveCampaigns: live,
      completedCampaigns: completed.length,
      volunteers,
      peopleHelped: helped,
      raised: raisedRows[0] ? raisedRows[0].total : 0,
      package: PACKAGE,
    });
  } catch (err) {
    serverError(res, err);
  }
}

// GET /api/public/campaigns
async function listCampaigns(req, res) {
  try {
    const campaigns = await Campaign.find(await publicCampaignFilter()).populate("manager", "name organization").sort({ startDate: 1 });
    const money = await raisedFor(campaigns.map((c) => c._id));
    const taskCounts = await Task.aggregate([
      { $match: { campaign: { $in: campaigns.map((c) => c._id) } } },
      { $group: { _id: "$campaign", n: { $sum: 1 } } },
    ]);
    const tc = {};
    taskCounts.forEach((t) => (tc[String(t._id)] = t.n));
    res.json({ campaigns: campaigns.map((c) => publicCampaign(c, money[String(c._id)], { taskCount: tc[String(c._id)] || 0 })) });
  } catch (err) {
    serverError(res, err);
  }
}

// A completed campaign counts publicly only if its manager sent a completion report
const hasReport = (c) => !!(c.completionReport && c.completionReport.summary);

// GET /api/public/completed  - finished campaigns and what they achieved (Req 23)
// Shown whatever the manager's package: it is the history of work already done.
async function listCompleted(req, res) {
  try {
    // Newest first; campaigns without a completion report are left out (nothing to prove)
    const campaigns = (
      await Campaign.find({ status: "completed" })
        .populate("manager", "name organization")
        .sort({ completedAt: -1, endDate: -1 })
        .limit(100)
    ).filter(hasReport);
    const money = await raisedFor(campaigns.map((c) => c._id));
    res.json({
      campaigns: campaigns.map((c) => {
        const r = c.completionReport || {};
        const st = r.stats || {};
        return {
          _id: c._id,
          title: c.title,
          category: c.category,
          location: c.location,
          startDate: c.startDate,
          endDate: c.endDate,
          completedAt: c.completedAt,
          organization: c.manager ? c.manager.organization || c.manager.name : "",
          peopleHelped: r.beneficiariesReached || 0,
          volunteers: st.volunteersContributed || st.volunteersJoined || 0,
          tasksDone: st.tasksVerified || 0,
          summary: String(r.summary || c.description || "").slice(0, 180),
          raised: (money[String(c._id)] || {}).raised || 0,
        };
      }),
    });
  } catch (err) {
    serverError(res, err);
  }
}

// GET /api/public/campaigns/:id  - details with the planned tasks
async function getCampaign(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Campaign not found" });
    const campaign = await Campaign.findById(req.params.id);
    if (!(await isPublic(campaign))) return res.status(404).json({ message: "This campaign is not available" });
    const manager = await User.findById(campaign.manager).select("name organization");
    const [money, tasks, accepted, donations] = await Promise.all([
      raisedFor([campaign._id]),
      Task.find({ campaign: campaign._id }).sort({ deadline: 1 }),
      Application.countDocuments({ campaign: campaign._id, status: "accepted" }),
      Payment.find({ type: "donation", status: "paid", campaign: campaign._id }).sort({ paidAt: -1 }).limit(5),
    ]);
    res.json({
      campaign: publicCampaign({ ...(campaign.toObject ? campaign.toObject() : campaign), manager }, money[String(campaign._id)], {
        volunteersJoined: accepted,
        tasks: tasks.map((t) => ({
          title: t.title,
          description: t.description,
          requiredSkill: t.requiredSkill,
          priority: t.priority,
          deadline: t.deadline,
          status: t.status === "completed" ? "done" : t.assignedTo ? "taken" : "open",
        })),
        recentDonors: donations.map((d) => ({ name: d.anonymous ? "Anonymous" : d.donorName, amount: d.amount, message: d.message, paidAt: d.paidAt })),
      }),
    });
  } catch (err) {
    serverError(res, err);
  }
}

module.exports = { listCompleted, stats, listCampaigns, getCampaign };
