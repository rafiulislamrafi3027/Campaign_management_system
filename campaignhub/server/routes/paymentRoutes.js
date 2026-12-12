const router = require("express").Router();
const p = require("../controllers/paymentController");
const { auth, allowRoles } = require("../middleware/auth");

// Public: anyone can donate and use the checkout page (no login)
router.post("/donate", p.startDonation);
router.get("/checkout/:ref", p.getCheckout);
router.post("/checkout/:ref/pay", p.payCheckout);
router.post("/checkout/:ref/cancel", p.cancelCheckout);

// SSLCommerz sends the payer (and its server) back to these links
router.post("/sslcommerz/success", p.sslSuccess);
router.post("/sslcommerz/fail", p.sslFail);
router.post("/sslcommerz/cancel", p.sslCancel);
router.post("/sslcommerz/ipn", p.sslIpn);

// Manager: monthly package and donations to own campaigns
router.get("/package", auth, allowRoles("manager"), p.packageStatus);
router.post("/package", auth, allowRoles("manager"), p.startPackage);
router.get("/campaign/:id", auth, allowRoles("manager"), p.campaignDonations);

// Admin: every payment
router.get("/admin", auth, allowRoles("admin"), p.adminPayments);

module.exports = router;
