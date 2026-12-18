const Owner = require("../models/Owner");
const { emailQuery } = require("../helpers/misc");
const tokens = require("../helpers/tokens");

const publicOwner = (owner) => ({
  _id: owner._id,
  name: owner.name,
  email: owner.email,
  phone: owner.phone,
  role: owner.role,
  photo: owner.photo,
  isVerified: owner.isVerified,
});

// Operators register themselves; they always start as unverified "owner"s.
exports.signup = async (req, res) => {
  const { name, email, password, phone, citizenshipNumber } = req.body;

  const ownerExists = await Owner.findOne(emailQuery(email));
  if (ownerExists) {
    return res.status(403).json({ status: "FAILED", error: "Email is taken!" });
  }

  const owner = new Owner({
    name,
    email: String(email).trim().toLowerCase(),
    password,
    phone,
    citizenshipNumber,
    role: "owner",
    isVerified: false,
  });
  await owner.save();

  res.status(201).json({ status: "OK", owner: publicOwner(owner) });
};

exports.signin = async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ status: "FAILED", error: "Email and password are required." });
  }

  const owner = await Owner.findOne(emailQuery(email));
  if (!owner || !owner.authenticate(password)) {
    return res.status(401).json({ status: "FAILED", error: "That email and password combination is incorrect." });
  }

  if (owner.needsRehash()) {
    owner.password = password;
    await owner.save();
  }

  const token = tokens.signOwnerToken(owner);
  const profile = publicOwner(owner);
  return res.json({ token, owner: profile, user: profile });
};

// Issues a fresh token for an operator who is already signed in.
exports.refreshToken = async (req, res) => {
  const owner = await Owner.findById(req.ownerauth._id);
  if (!owner) return res.status(401).json({ status: "FAILED", error: "Not authorized" });
  return res.json({ token: tokens.signOwnerToken(owner) });
};

const loadOwner = async (req) => {
  const decoded = tokens.verify(req.headers.authorization);
  if (!decoded || !decoded._id || decoded.purpose || decoded.kind === "user") return null;
  return Owner.findById(decoded._id).select("name email role salt hashed_password isVerified");
};

exports.requireOwnerSignin = async (req, res, next) => {
  const owner = await loadOwner(req);
  if (!owner) return res.status(401).json({ status: "FAILED", error: "Not authorized" });
  req.ownerauth = owner;
  next();
};

exports.requireSuperadminSignin = async (req, res, next) => {
  const owner = await loadOwner(req);
  if (!owner || owner.role !== "superadmin") {
    return res.status(401).json({ status: "FAILED", error: "Not authorized" });
  }
  req.ownerauth = owner;
  next();
};

const sameId = (a, b) => Boolean(a && b && String(a._id || a) === String(b._id || b));

exports.isPoster = (req, res, next) => {
  const allowed =
    req.bus && req.ownerauth && (req.ownerauth.role === "superadmin" || sameId(req.bus.owner, req.ownerauth));
  if (!allowed) {
    return res.status(403).json({ status: "FAILED", error: "User is not authorized to perform this action" });
  }
  next();
};

exports.isBookingOwner = (req, res, next) => {
  const allowed =
    req.booking && req.ownerauth && (req.ownerauth.role === "superadmin" || sameId(req.booking.owner, req.ownerauth));
  if (!allowed) {
    return res.status(403).json({ status: "FAILED", error: "User is not authorized to perform this action" });
  }
  next();
};

// The signed-in operator is viewing or editing their own profile (or is a superadmin).
exports.isAuth = (req, res, next) => {
  const allowed =
    req.ownerprofile && req.ownerauth && (req.ownerauth.role === "superadmin" || sameId(req.ownerprofile, req.ownerauth));
  if (!allowed) return res.status(403).json({ status: "FAILED", error: "Access denied" });
  next();
};
