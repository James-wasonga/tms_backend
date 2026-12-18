const jwt = require("jsonwebtoken");

const secret = () => {
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is not set");
  return process.env.JWT_SECRET;
};

const sign = (payload, expiresIn) => jwt.sign(payload, secret(), { algorithm: "HS256", expiresIn });

// Returns the decoded token, or null if it is missing, invalid or expired.
const verify = (header) => {
  if (!header) return null;
  const token = String(header).startsWith("Bearer ") ? String(header).slice(7) : String(header);
  try {
    return jwt.verify(token, secret(), { algorithms: ["HS256"] });
  } catch (err) {
    return null;
  }
};

const userPayload = (user) => ({
  _id: user._id.toString(),
  name: user.name,
  email: user.email,
  phone: user.phone,
  address: user.address,
});

const ownerPayload = (owner) => ({
  _id: owner._id.toString(),
  name: owner.name,
  email: owner.email,
  role: owner.role,
  avatar: owner.photo || null,
});

module.exports = {
  sign,
  verify,
  userPayload,
  ownerPayload,
  signUserToken: (user) => sign({ ...userPayload(user), kind: "user" }, process.env.USER_TOKEN_TTL || "7d"),
  signOwnerToken: (owner) => sign({ ...ownerPayload(owner), kind: "owner" }, process.env.OWNER_TOKEN_TTL || "24h"),
  // `kind` is "user" or "owner", so a link only works for the account type it was sent to.
  signResetToken: (account, kind) => sign({ _id: account._id.toString(), purpose: "reset", kind }, "1h"),
};
