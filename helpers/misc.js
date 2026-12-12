const CronJob = require("cron").CronJob;
const Bus = require("../models/Bus");

const TIMEZONE = "Africa/Nairobi";

// Today's date in Kenya as YYYY-MM-DD.
const todayInKenya = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// A bus stays available for the whole of its journey day (Kenyan time).
exports.checkDateAvailability = (date) => {
  if (!date) return true;
  const value = String(date).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10) >= todayInKenya();
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return true;
  parsed.setHours(23, 59, 59, 999);
  return parsed >= new Date();
};

exports.todayInKenya = todayInKenya;

// Accepts 07XXXXXXXX, 01XXXXXXXX, 7XXXXXXXX, 2547XXXXXXXX or +2547XXXXXXXX.
// Returns 2547XXXXXXXX / 2541XXXXXXXX, or null if it isn't a Kenyan mobile number.
exports.normaliseKenyanPhone = (input) => {
  const digits = String(input || "").replace(/\D/g, "");
  let local = null;
  if (/^254[17]\d{8}$/.test(digits)) local = digits.slice(3);
  else if (/^0[17]\d{8}$/.test(digits)) local = digits.slice(1);
  else if (/^[17]\d{8}$/.test(digits)) local = digits;
  return local ? `254${local}` : null;
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Case-insensitive exact match for an email. Older sign-ups were stored with
// Gmail dots and "+tags" stripped, so those forms are matched too.
exports.emailQuery = (email) => {
  const clean = String(email || "").trim().toLowerCase();
  const variants = new Set([clean]);
  const [local, domain] = clean.split("@");
  if (local && /^(gmail|googlemail)\.com$/.test(domain || "")) {
    variants.add(`${local.split("+")[0].replace(/\./g, "")}@gmail.com`);
  }
  return { $or: [...variants].map((v) => ({ email: new RegExp(`^${escapeRegex(v)}$`, "i") })) };
};

exports.runEveryMidnight = () => {
  new CronJob(
    "0 0 0 * * *",
    async function () {
      // Keep the demo schedule topped up (no-op when SEED_DEMO_BUSES=false).
      await require("../seeds/buses").seedBuses();
      const buses = await Bus.find({ isAvailable: true, journeyDate: { $exists: true, $ne: "" } });
      for (const bus of buses) {
        if (!exports.checkDateAvailability(bus.journeyDate)) {
          bus.isAvailable = false;
          await bus.save();
        }
      }
    },
    null,
    true,
    TIMEZONE
  );
};
