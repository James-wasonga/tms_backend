const express = require("express");
const { signup, signin, refreshToken, requireOwnerSignin } = require("../controllers/auth-owner");
const { ownerSignupValidator } = require("../validator");
const { authLimiter } = require("../helpers/rateLimit");

const router = express.Router();

router.post("/signup", authLimiter, ownerSignupValidator, signup);
router.post("/signin", authLimiter, signin);
router.post("/refreshtoken", requireOwnerSignin, refreshToken);

module.exports = router;
