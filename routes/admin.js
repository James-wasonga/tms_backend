const router = require("express").Router();
const { stats, payments } = require("../controllers/admin");
const { requireOwnerSignin, requireSuperadminSignin } = require("../controllers/auth-owner");

router.get("/stats", requireOwnerSignin, stats);
router.get("/payments", requireSuperadminSignin, payments);

module.exports = router;
