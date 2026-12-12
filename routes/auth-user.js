const express = require("express");
const { signup, signin, forgotPassword, resetPassword } = require("../controllers/auth-user");
const { userSignupValidator, passwordResetValidator } = require("../validator");
const { authLimiter, resetLimiter } = require("../helpers/rateLimit");

const router = express.Router();

router.post("/signup", authLimiter, userSignupValidator, signup);
router.post("/signin", authLimiter, signin);

router.put("/forgot-password", resetLimiter, forgotPassword);
router.put("/reset-password", resetLimiter, passwordResetValidator, resetPassword);

module.exports = router;
