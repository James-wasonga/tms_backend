const Owner = require("../models/Owner");
const Bus = require("../models/Bus");
const Booking = require("../models/Booking");
const sharp = require("sharp");
const path = require("path");
const fs = require("fs");

const SAFE_FIELDS = "name email phone role photo isVerified citizenshipNumber createdAt updatedAt";

// Superadmin list of operators, with how many buses and bookings each has.
exports.getAllOwners = async (req, res) => {
  const [owners, buses, bookings] = await Promise.all([
    Owner.find().sort({ createdAt: -1 }).select(SAFE_FIELDS).lean(),
    Bus.aggregate([{ $group: { _id: "$owner", buses: { $sum: 1 } } }]),
    Booking.aggregate([
      { $match: { status: { $ne: "cancelled" } } },
      { $group: { _id: "$owner", bookings: { $sum: 1 }, revenue: { $sum: { $ifNull: ["$amount", 0] } } } },
    ]),
  ]);
  const busCount = new Map(buses.map((b) => [String(b._id), b.buses]));
  const bookingStats = new Map(bookings.map((b) => [String(b._id), b]));
  res.json(owners.map((o) => ({
    ...o,
    buses: busCount.get(String(o._id)) || 0,
    bookings: (bookingStats.get(String(o._id)) || {}).bookings || 0,
    revenue: (bookingStats.get(String(o._id)) || {}).revenue || 0,
  })));
};

exports.ownerById = async (req, res, next, id) => {
  const owner = await Owner.findById(id).select(SAFE_FIELDS).catch(() => null);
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

// PATCH /api/owners/:ownerId/status — a superadmin approves or suspends an operator.
// Unapproved operators can sign in but can't publish buses.
exports.setStatus = async (req, res) => {
  if (typeof req.body.isVerified !== "boolean") {
    return res.status(400).json({ error: "isVerified must be true or false" });
  }
  const owner = await Owner.findById(req.ownerprofile._id);
  if (owner.role === "superadmin") return res.status(400).json({ error: "Superadmin accounts can't be changed here." });
  owner.isVerified = req.body.isVerified;
  await owner.save();
  res.json({ _id: owner._id, name: owner.name, email: owner.email, isVerified: owner.isVerified, role: owner.role });
};
