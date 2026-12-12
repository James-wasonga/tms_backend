const Owner = require("../models/Owner");
const sharp = require("sharp");
const path = require("path");
const fs = require("fs");

const SAFE_FIELDS = "name email phone role photo isVerified createdAt updatedAt";

exports.getAllOwners = async (req, res) => {
  const owners = await Owner.find().sort({ createdAt: -1 }).select(SAFE_FIELDS);
  res.json(owners);
};

exports.ownerById = async (req, res, next, id) => {
  const owner = await Owner.findById(id).select(`${SAFE_FIELDS} citizenshipNumber`).catch(() => null);
  if (!owner) return res.status(404).json({ status: "FAILED", error: "Owner not found!" });
  req.ownerprofile = owner;
  next();
};

exports.read = (req, res) => res.json(req.ownerprofile);

// Operators can change their avatar and password.
exports.update = async (req, res) => {
  const owner = await Owner.findById(req.ownerprofile._id);

  if (req.file !== undefined) {
    const { filename } = req.file;
    const output = filename.replace(/\.[^.]+$/, ".jpg");
    try {
      await sharp(req.file.path).resize(800).jpeg({ quality: 82 }).toFile(path.resolve(req.file.destination, "resized", output));
    } finally {
      fs.unlink(req.file.path, () => {});
    }
    owner.photo = "uploads/ownerAvatar/resized/" + output;
  }

  if (req.body.oldPassword || req.body.newPassword) {
    if (!req.body.oldPassword || !req.body.newPassword) {
      return res.status(400).json({ error: "Enter your current and new password." });
    }
    if (!owner.authenticate(req.body.oldPassword)) {
      return res.status(401).json({ error: "Password does not match" });
    }
    if (String(req.body.newPassword).length < 8 || !/\d/.test(req.body.newPassword)) {
      return res.status(400).json({ error: "Password must be at least 8 characters and include a number." });
    }
    owner.password = req.body.newPassword;
  }

  await owner.save();
  const { hashed_password, salt, ...rest } = owner.toObject();
  res.json(rest);
};
