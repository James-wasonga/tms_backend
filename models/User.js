const mongoose = require("mongoose");
const { applyPasswordMethods } = require("../helpers/password");

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      trim: true,
      required: true,
      maxlength: 60,
    },
    address: {
      type: String,
      trim: true,
      required: false,
      maxlength: 64,
      default: ""
    },
    email: {
      type: String,
      trim: true,
    },
    info: {
      type: String,
      trim: true,
      maxlength: 32,
    },
    phone: {
      type: String,
      trim: true,
      required: false,
      default: ""
    },
    hashed_password: {
      type: String,
      required: true,
    },
    photo: {
      type: String,
    },
    // Current password-reset token (a short-lived JWT). Cleared once used.
    resetToken: {
      type: String,
      select: false,
    },
    salt: String,
    isVerified: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

applyPasswordMethods(userSchema);

module.exports = mongoose.model("User", userSchema);
