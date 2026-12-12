const Bus = require("../models/Bus");

const MAX_SEATS_PER_BOOKING = 6;

// Parses seats from an array or a "0,1" string into unique integers.
const parseSeats = (value) => {
  const raw = Array.isArray(value) ? value : String(value ?? "").split(",");
  const seats = raw.map((s) => (typeof s === "string" ? s.trim() : s)).filter((s) => s !== "" && s !== null && s !== undefined).map(Number);
  if (seats.some((n) => !Number.isInteger(n) || n < 0)) return null;
  return [...new Set(seats)].sort((a, b) => a - b);
};

// Checks seats against a bus. Returns an error message, or null if they are valid.
const seatProblem = (bus, seats, { max = MAX_SEATS_PER_BOOKING } = {}) => {
  if (!seats || seats.length === 0) return "Choose at least one seat.";
  if (seats.length > max) return `You can book up to ${max} seats at a time.`;
  const total = bus.numberOfSeats || 0;
  if (seats.some((n) => n >= total)) return "One or more of those seats don't exist on this bus.";
  const taken = new Set([...(bus.bookedSeat || []), ...(bus.soldSeat || [])].map(String));
  if (seats.some((n) => taken.has(String(n)))) return "Sorry, one or more of those seats were just taken. Please choose others.";
  return null;
};

// Marks seats as taken only if none of them are already taken. Seats are stored
// as numbers, but older records may hold strings, so both forms are checked.
const claimSeats = async (busId, seats, field = "bookedSeat") => {
  const both = [...seats, ...seats.map(String)];
  return Bus.findOneAndUpdate(
    { _id: busId, bookedSeat: { $nin: both }, soldSeat: { $nin: both } },
    { $push: { [field]: { $each: seats } }, $inc: { seatsAvailable: -seats.length } },
    { new: true }
  );
};

const releaseSeats = async (busId, seats) => {
  if (!busId || !seats || seats.length === 0) return null;
  const both = [...seats, ...seats.map(String)];
  const bus = await Bus.findByIdAndUpdate(busId, { $pull: { bookedSeat: { $in: both }, soldSeat: { $in: both } } }, { new: true });
  if (bus) {
    const taken = new Set([...(bus.bookedSeat || []), ...(bus.soldSeat || [])].map(String)).size;
    bus.seatsAvailable = Math.max(0, (bus.numberOfSeats || 0) - taken);
    await bus.save();
  }
  return bus;
};

module.exports = { MAX_SEATS_PER_BOOKING, parseSeats, seatProblem, claimSeats, releaseSeats };
