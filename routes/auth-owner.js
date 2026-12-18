const express = require("express");
const { signup, signin, refreshToken, requireOwnerSignin } = require("../controllers/auth-owner");
const { ownerReset } = require("../controllers/password-reset");
const { ownerSignupValidator, passwordResetValidator } = require("../validator");
const { authLimiter, resetLimiter, newPasswordLimiter } = require("../helpers/rateLimit");

const router = express.Router();

router.post("/signup", authLimiter, ownerSignupValidator, signup);
router.post("/signin", authLimiter, signin);
router.post("/refreshtoken", requireOwnerSignin, refreshToken);

router.put("/forgot-password", resetLimiter, ownerReset.forgotPassword);
router.put("/reset-password", newPasswordLimiter, passwordResetValidator, ownerReset.resetPassword);

module.exports = router;
