const router = require("express").Router();
const p = require("../controllers/publicController");

// No login needed - used by the landing page
router.get("/stats", p.stats);
router.get("/campaigns", p.listCampaigns);
router.get("/completed", p.listCompleted);
router.get("/campaigns/:id", p.getCampaign);

module.exports = router;
