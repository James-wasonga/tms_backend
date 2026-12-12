const bcrypt = require("bcryptjs");
const crypto = require("crypto");

const BCRYPT_ROUNDS = 10;

const isBcryptHash = (hash) => typeof hash === "string" && /^\$2[aby]\$/.test(hash);

// Older accounts were stored as an HMAC-SHA1 of the password keyed with a
// per-user salt. They still sign in, and are upgraded to bcrypt on success.
const legacyHash = (password, salt) => {
  if (!password || !salt) return "";
  try {
    return crypto.createHmac("sha1", salt).update(password).digest("hex");
  } catch (err) {
    return "";
  }
};

const safeEqual = (a, b) => {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
};

// Adds a `password` virtual plus authenticate()/needsRehash() to a schema
// with `hashed_password` and `salt` fields.
const applyPasswordMethods = (schema) => {
  schema
    .virtual("password")
    .set(function (password) {
      this._password = password;
      this.salt = undefined;
      this.hashed_password = password ? bcrypt.hashSync(String(password), BCRYPT_ROUNDS) : "";
    })
    .get(function () {
      return this._password;
    });

  schema.methods.authenticate = function (plainText) {
    if (!plainText || !this.hashed_password) return false;
    if (isBcryptHash(this.hashed_password)) {
      return bcrypt.compareSync(String(plainText), this.hashed_password);
    }
    return safeEqual(legacyHash(String(plainText), this.salt), this.hashed_password);
  };

  schema.methods.needsRehash = function () {
    return !isBcryptHash(this.hashed_password);
  };
};

module.exports = { applyPasswordMethods };
