const express = require("express");
const { signup, signin } = require("../controllers/auth-user");
const { userReset } = require("../controllers/password-reset");
const { userSignupValidator, passwordResetValidator } = require("../validator");
const { authLimiter, resetLimiter, newPasswordLimiter } = require("../helpers/rateLimit");

const router = express.Router();

router.post("/signup", authLimiter, userSignupValidator, signup);
router.post("/signin", authLimiter, signin);

router.put("/forgot-password", resetLimiter, userReset.forgotPassword);
router.put("/reset-password", newPasswordLimiter, passwordResetValidator, userReset.resetPassword);

module.exports = router;
