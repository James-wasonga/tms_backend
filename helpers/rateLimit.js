const rateLimit = require("express-rate-limit");

// Behind a host's proxies several people can share one apparent IP, so limits
// are keyed by the account or email being used where possible.
const limiter = (windowMinutes, limit, message, keyGenerator) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    keyGenerator,
    message: { status: "FAILED", error: message },
  });

const byEmail = (req) => `${req.ip}|${String((req.body && req.body.email) || "").trim().toLowerCase()}`;

module.exports = {
  // Sign-in and sign-up attempts per IP and email.
  authLimiter: limiter(15, 20, "Too many attempts. Please wait a few minutes and try again.", byEmail),
  // Password reset emails per IP and email.
  resetLimiter: limiter(15, 5, "Too many reset requests. Please wait a few minutes and try again.", byEmail),
  // New-password submissions per reset link, so people sharing a mobile network address don't block each other.
  newPasswordLimiter: limiter(15, 10, "Too many attempts. Please wait a few minutes and try again.", (req) => `reset|${(req.body && req.body.resetPasswordLink) || req.ip}`),
  // M-Pesa prompts per signed-in user, so nobody can flood a phone with STK pushes.
  paymentLimiter: limiter(10, 10, "Too many payment requests. Please wait a few minutes and try again.", (req) => String(req.userauth._id)),
};
