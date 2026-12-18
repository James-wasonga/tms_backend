const User = require("../models/User");
const { emailQuery } = require("../helpers/misc");
const tokens = require("../helpers/tokens");

const INVALID_LOGIN = "That email and password combination is incorrect.";

exports.signup = async (req, res) => {
  const { name, email, phone, address, password } = req.body;

  const userExists = await User.findOne(emailQuery(email));
  if (userExists) {
    return res.status(403).json({ status: "FAILED", error: "An account with that email already exists." });
  }

  const user = new User({
    name,
    email: String(email).trim().toLowerCase(),
    phone: phone ? String(phone).trim() : "",
    address: address ? String(address).trim() : "",
    password,
  });
  await user.save();

  const token = tokens.signUserToken(user);
  res.status(201).json({ code: 201, token, user: tokens.userPayload(user) });
};

exports.signin = async (req, res) => {
  const { email, password, phone_number } = req.body;
  if (!password || (!email && !phone_number)) {
    return res.status(400).json({ status: "FAILED", error: "Email and password are required." });
  }

  const user = email
    ? await User.findOne(emailQuery(email))
    : await User.findOne({ phone: String(phone_number).trim() });

  if (!user || !user.authenticate(password)) {
    return res.status(401).json({ status: "FAILED", error: INVALID_LOGIN });
  }

  // Move accounts with the old password hash to bcrypt.
  if (user.needsRehash()) {
    user.password = password;
    await user.save();
  }

  const token = tokens.signUserToken(user);
  return res.json({ token, user: tokens.userPayload(user) });
};

exports.requireUserSignin = async (req, res, next) => {
  const decoded = tokens.verify(req.headers.authorization);
  if (decoded && decoded._id && !decoded.purpose && decoded.kind !== "owner") {
    const user = await User.findById(decoded._id).select("name email phone address");
    if (user) {
      req.userauth = user;
      return next();
    }
  }
  return res.status(401).json({ status: "FAILED", error: "Your session has expired. Please sign in again." });
};

exports.checkUserSignin = async (req, res, next) => {
  const decoded = tokens.verify(req.headers.authorization);
  if (decoded && decoded._id && !decoded.purpose && decoded.kind !== "owner") {
    const user = await User.findById(decoded._id).select("name");
    if (user) req.userauth = user;
  }
  next();
};

exports.isUser = (req, res, next) => {
  const same = req.userprofile && req.userauth && req.userprofile._id.toString() === req.userauth._id.toString();
  if (!same) return res.status(403).json({ error: "Access denied" });
  next();
};

