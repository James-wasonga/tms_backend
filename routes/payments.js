const router = require("express").Router();
const { stkPush, callback, status } = require("../controllers/payments");
const { requireUserSignin } = require("../controllers/auth-user");
const { paymentLimiter } = require("../helpers/rateLimit");

router.post("/mpesa-stk", requireUserSignin, paymentLimiter, stkPush);
router.post("/mpesa-callback", callback);
router.get("/mpesa-status/:checkoutRequestId", requireUserSignin, status);

module.exports = router;
