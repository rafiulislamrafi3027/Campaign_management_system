const mongoose = require("mongoose");

// One online payment (Req 24, 25)
//   type "package"  - a Manager pays the monthly package fee
//   type "donation" - anyone donates to a campaign (fundraising)
// The payment starts as "pending" when the checkout page opens and becomes
// "paid" only after the payment gateway (SSLCommerz) confirms it.
const paymentSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["package", "donation"], required: true },
    ref: { type: String, required: true, unique: true }, // random checkout reference (used in the payment link)
    amount: { type: Number, required: true, min: 1 },     // BDT
    status: { type: String, enum: ["pending", "paid", "failed", "cancelled"], default: "pending" },
    method: { type: String, enum: ["", "bkash", "nagad", "card", "other"], default: "" },
    gateway: { type: String, enum: ["sslcommerz", "demo"], default: "demo" }, // demo = back-up checkout page
    gatewayUrl: { type: String, default: "" },            // SSLCommerz checkout page for this payment
    transactionId: { type: String, default: "" },         // bank / wallet transaction ID
    valId: { type: String, default: "" },                 // SSLCommerz validation ID
    failReason: { type: String, default: "" },
    paidAt: Date,

    // package
    manager: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    days: { type: Number },
    periodStart: Date,
    periodEnd: Date,

    // donation
    campaign: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign" },
    donorName: { type: String, trim: true, maxlength: 80, default: "" },
    donorEmail: { type: String, trim: true, lowercase: true, maxlength: 120, default: "" },
    anonymous: { type: Boolean, default: false },
    message: { type: String, trim: true, maxlength: 300, default: "" },
  },
  { timestamps: true }
);

paymentSchema.index({ campaign: 1, status: 1 });
paymentSchema.index({ manager: 1, status: 1 });

module.exports = mongoose.model("Payment", paymentSchema);
