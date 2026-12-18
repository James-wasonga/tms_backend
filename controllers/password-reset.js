const User = require("../models/User");
const Owner = require("../models/Owner");
const { sendEmail, emailConfigured } = require("../helpers/mailer");
const { emailQuery } = require("../helpers/misc");
const tokens = require("../helpers/tokens");

const NOT_SENT = "We couldn't send the reset email right now. Please try again later or contact support.";

const clientUrl = () =>
  (process.env.CLIENT_URL || (process.env.RENDER ? "https://movelink.vercel.app" : "http://localhost:3000")).replace(/\/$/, "");

const escapeHtml = (s) =>
  String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Passengers and operators reset passwords the same way, on separate accounts.
const passwordReset = (Model, kind, page) => ({
  forgotPassword: async (req, res) => {
    const email = req.body && req.body.email;
    if (!email || typeof email !== "string") {
      return res.status(400).json({ status: "FAILED", error: "Enter your email address." });
    }
    if (!emailConfigured()) {
      console.error("Password reset requested, but email is not set up (BREVO_API_KEY and EMAIL_FROM).");
      return res.status(503).json({ status: "FAILED", error: NOT_SENT });
    }

    const message = "If an account exists for that email, we've sent a link to reset the password.";
    const account = await Model.findOne(emailQuery(email));
    if (!account) return res.json({ message });

    const token = tokens.signResetToken(account, kind);
    await Model.updateOne({ _id: account._id }, { $set: { resetToken: token } });

    const link = `${clientUrl()}/${page}/${token}`;
    const appName = process.env.APP_NAME || "MoveLink";
    const sent = await sendEmail({
      fromName: appName,
      to: account.email,
      subject: `Reset your ${appName} password`,
      text: `Hi ${account.name},\n\nUse this link to set a new password. It expires in 1 hour:\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
      html: `<p>Hi ${escapeHtml(account.name)},</p><p>Use the button below to set a new password. The link expires in 1 hour.</p><p><a href="${link}" style="display:inline-block;padding:12px 20px;background:#059669;color:#fff;border-radius:8px;text-decoration:none">Reset password</a></p><p>If you didn't ask for this, you can ignore this email.</p>`,
    });
    if (!sent) return res.status(502).json({ status: "FAILED", error: NOT_SENT });

    return res.json({ message });
  },

  resetPassword: async (req, res) => {
    const { resetPasswordLink, newPassword } = req.body;
    const invalid = () =>
      res.status(401).json({ status: "FAILED", error: "This reset link is invalid or has expired. Please request a new one." });

    const decoded = tokens.verify(resetPasswordLink);
    if (!decoded || decoded.purpose !== "reset" || !decoded._id || (decoded.kind || "user") !== kind) return invalid();

    const account = await Model.findById(decoded._id).select("+resetToken");
    if (!account || !account.resetToken || account.resetToken !== resetPasswordLink) return invalid();

    account.password = newPassword;
    account.resetToken = undefined;
    // Older accounts may have fields that no longer pass validation.
    await account.save({ validateModifiedOnly: true });
    // Clear the field left by the old reset implementation, if present.
    await Model.collection.updateOne({ _id: account._id }, { $unset: { resetPasswordLink: "" } });

    return res.json({ message: "Your password has been reset. You can now sign in." });
  },
});

exports.userReset = passwordReset(User, "user", "reset-password");
exports.ownerReset = passwordReset(Owner, "owner", "owner-reset-password");
