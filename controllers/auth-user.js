const User = require("../models/User");
const { sendEmail } = require("../helpers");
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
  if (decoded && decoded._id && decoded.kind !== "owner") {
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
  if (decoded && decoded._id && decoded.kind !== "owner") {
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

exports.forgotPassword = async (req, res) => {
  const email = req.body && req.body.email;
  if (!email) return res.status(400).json({ status: "FAILED", error: "Enter your email address." });

  // Same answer whether or not the account exists, so emails can't be probed.
  const message = "If an account exists for that email, we've sent a link to reset the password.";

  const user = await User.findOne(emailQuery(email));
  if (!user) return res.json({ message });

  const token = tokens.signResetToken(user);
  await User.updateOne({ _id: user._id }, { $set: { resetToken: token } });

  const clientUrl = (process.env.CLIENT_URL || "http://localhost:3000").replace(/\/$/, "");
  const link = `${clientUrl}/reset-password/${token}`;
  const appName = process.env.APP_NAME || "MoveLink";

  sendEmail({
    from: `"${appName}" <${process.env.GOOGLE_EMAIL || "no-reply@movelink.co.ke"}>`,
    to: user.email,
    subject: `Reset your ${appName} password`,
    text: `Hi ${user.name},\n\nUse this link to set a new password. It expires in 1 hour:\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
    html: `<p>Hi ${user.name.replace(/[<>&"]/g, "")},</p><p>Use the button below to set a new password. The link expires in 1 hour.</p><p><a href="${link}" style="display:inline-block;padding:12px 20px;background:#059669;color:#fff;border-radius:8px;text-decoration:none">Reset password</a></p><p>If you didn't ask for this, you can ignore this email.</p>`,
  });

  return res.json({ message });
};

exports.resetPassword = async (req, res) => {
  const { resetPasswordLink, newPassword } = req.body;
  const invalid = () =>
    res.status(401).json({ status: "FAILED", error: "This reset link is invalid or has expired. Please request a new one." });

  const decoded = tokens.verify(resetPasswordLink);
  if (!decoded || decoded.purpose !== "reset" || !decoded._id) return invalid();

  const user = await User.findById(decoded._id).select("+resetToken");
  if (!user || !user.resetToken || user.resetToken !== resetPasswordLink) return invalid();

  user.password = newPassword;
  user.resetToken = undefined;
  await user.save();
  // Clear the field left by the old reset implementation, if present.
  await User.collection.updateOne({ _id: user._id }, { $unset: { resetPasswordLink: "" } });

  return res.json({ message: "Your password has been reset. You can now sign in." });
};
