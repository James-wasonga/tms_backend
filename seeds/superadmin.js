const Owner = require("../models/Owner");

// Creates the first superadmin from SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD
// (and optional SUPERADMIN_NAME / SUPERADMIN_PHONE). Does nothing if they are
// not set or the account already exists.
exports.seedSuperAdmin = async () => {
  const email = (process.env.SUPERADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.SUPERADMIN_PASSWORD || "";
  if (!email || !password) return;

  if (password.length < 12) {
    console.warn("SUPERADMIN_PASSWORD must be at least 12 characters; superadmin not created.");
    return;
  }

  const ownerExists = await Owner.findOne({ email });
  if (ownerExists) return;

  await new Owner({
    email,
    password,
    role: "superadmin",
    name: process.env.SUPERADMIN_NAME || "Administrator",
    citizenshipNumber: "N/A",
    phone: Number(String(process.env.SUPERADMIN_PHONE || "0").replace(/\D/g, "")) || 0,
    isVerified: true,
  }).save();
  console.warn("Superadmin created for", email);
};
