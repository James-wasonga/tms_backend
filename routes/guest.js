const express = require("express");
const router = express.Router();
const { getAllGuests } = require("../controllers/guest");
const { requireSuperadminSignin } = require("../controllers/auth-owner");

router.get("/", requireSuperadminSignin, getAllGuests);

module.exports = router;
