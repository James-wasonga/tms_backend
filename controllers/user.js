const User = require("../models/User");
const Booking = require("../models/Booking");
const { emailQuery } = require("../helpers/misc");

const SAFE_FIELDS = "name email phone address createdAt updatedAt";

const publicUser = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  address: user.address,
});

// Superadmin list of passengers with their booking totals.
exports.getAllUsers = async (req, res) => {
  const [users, stats] = await Promise.all([
    User.find().sort({ createdAt: -1 }).select(SAFE_FIELDS).lean(),
    Booking.aggregate([
      { $match: { user: { $ne: null }, status: { $ne: "cancelled" } } },
      { $group: { _id: "$user", bookings: { $sum: 1 }, spent: { $sum: { $ifNull: ["$amount", 0] } }, last: { $max: "$createdAt" } } },
    ]),
  ]);
  const byUser = new Map(stats.map((s) => [String(s._id), s]));
  res.json(users.map((u) => {
    const s = byUser.get(String(u._id)) || {};
    return { ...u, bookings: s.bookings || 0, spent: s.spent || 0, lastBooking: s.last || null };
  }));
};

exports.userById = async (req, res, next, id) => {
  const user = await User.findById(id).select(SAFE_FIELDS).catch(() => null);
  if (!user) return res.status(404).json({ status: "FAILED", error: "User not found!" });
  req.userprofile = user;
  next();
};

exports.read = (req, res) => res.json(req.userprofile);

// Updates the signed-in user's own profile.
exports.updateUser = async (req, res) => {
  const { name, email, phone, address } = req.body;
  const user = await User.findById(req.userauth._id);
  if (!user) return res.status(404).json({ status: "FAILED", error: "User not found!" });

  if (name !== undefined) {
    const clean = String(name).trim();
    if (clean.length < 2 || clean.length > 60) {
      return res.status(400).json({ status: "FAILED", error: "Name must be between 2 and 60 characters." });
    }
    user.name = clean;
  }

  if (email !== undefined && String(email).trim().toLowerCase() !== String(user.email || "").toLowerCase()) {
    const clean = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      return res.status(400).json({ status: "FAILED", error: "Enter a valid email address." });
    }
    const taken = await User.findOne({ ...emailQuery(clean), _id: { $ne: user._id } });
    if (taken) return res.status(409).json({ status: "FAILED", error: "That email is already used by another account." });
    user.email = clean;
  }

  if (phone !== undefined) user.phone = String(phone).trim().slice(0, 20);
  if (address !== undefined) user.address = String(address).trim().slice(0, 64);

  await user.save();
  return res.json({ status: "SUCCESS", message: "Profile updated successfully!", user: publicUser(user) });
};

// Changes the signed-in user's own password.
exports.changePassword = async (req, res) => {
  const { old_password, new_password } = req.body;
  if (!old_password || !new_password) {
    return res.status(400).json({ status: "FAILED", error: "Current and new passwords are required." });
  }

  const user = await User.findById(req.userauth._id);
  if (!user) return res.status(404).json({ status: "FAILED", error: "User not found!" });

  if (!user.authenticate(old_password)) {
    return res.status(400).json({ status: "FAILED", error: "Current password is incorrect." });
  }

  user.password = new_password;
  await user.save();
  return res.json({ status: "SUCCESS", message: "Password updated successfully!" });
};
