const express = require("express");
const router = express.Router();
const { userById, read, getAllUsers, updateUser, changePassword } = require("../controllers/user");
const { requireUserSignin } = require("../controllers/auth-user");
const { requireSuperadminSignin } = require("../controllers/auth-owner");
const { passwordChangeValidator } = require("../validator");

// Static routes must come before /:userId
router.get("/", requireSuperadminSignin, getAllUsers);
router.put("/update", requireUserSignin, updateUser);
router.put("/change-password", requireUserSignin, passwordChangeValidator, changePassword);

router.get("/:userId", requireSuperadminSignin, read);

router.param("userId", userById);

module.exports = router;
