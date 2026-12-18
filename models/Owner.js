const mongoose = require("mongoose");
const { applyPasswordMethods } = require("../helpers/password");

const ownerSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      trim: true,
      required: true,
      maxlength: 32,
    },
    citizenshipNumber: {
      type: String,
      trim: true,
      required: true,
      maxlength: 32,
    },
    phone: {
      type: Number,
      max: 9999999999,
      required: true,
    },
    isVerified: {
      type: Boolean,  
      default: false,
    },
    email: {
      type: String,
      trim: true,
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
    role: {
      type: String,
      enum: ["owner", "superadmin"],
      default: "owner",
    },
  },
  { timestamps: true }
);

applyPasswordMethods(ownerSchema);

module.exports = mongoose.model("Owner", ownerSchema);
