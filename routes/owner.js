const express = require("express");
const router = express.Router();
const { ownerById, read, update, getAllOwners } = require("../controllers/owner");
const { requireOwnerSignin, requireSuperadminSignin, isAuth } = require("../controllers/auth-owner");
const { uploadOwnerAvatar } = require("../helpers");

router.get("/", requireSuperadminSignin, getAllOwners);

router.get("/:ownerId", requireOwnerSignin, isAuth, read);
router.put("/:ownerId", requireOwnerSignin, isAuth, uploadOwnerAvatar, update);

router.param("ownerId", ownerById);

module.exports = router;
