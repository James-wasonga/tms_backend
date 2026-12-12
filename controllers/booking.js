const Booking = require("../models/Booking");
const Bus = require("../models/Bus");
const Payment = require("../models/Payment");
const { refreshStatus } = require("./payments");
const { parseSeats, seatProblem, claimSeats, releaseSeats } = require("../helpers/seats");

const BUS_FIELDS = "name slug fare departure_time journeyDate type busNumber image";

exports.bookingById = async (req, res, next, id) => {
  const booking = await Booking.findById(id)
    .populate("bus", BUS_FIELDS)
    .populate("owner", "name email")
    .populate("user guest", "name email phone")
    .catch(() => null);
  if (!booking) return res.status(404).json({ error: "booking not found" });
  req.booking = booking;
  next();
};

exports.getAllBookings = async (req, res) => {
  const bookings = await Booking.find({})
    .sort({ createdAt: -1 })
    .populate("bus", BUS_FIELDS)
    .populate("owner self", "name email")
    .populate("user guest", "name email phone");
  res.status(200).json({ data: bookings, status: "OK" });
};

exports.getOwnerBookings = async (req, res) => {
  const bookings = await Booking.find({ owner: req.ownerauth._id })
    .sort({ createdAt: -1 })
    .populate("bus", BUS_FIELDS)
    .populate("self", "name email")
    .populate("user guest", "name email phone");
  res.status(200).json({ data: bookings, status: "OK" });
};

// POST /api/bookings/sold/:busSlug — an operator records seats sold at the counter.
exports.postSold = async (req, res) => {
  const bus = req.bus;
  const seats = parseSeats(req.body.seats !== undefined ? req.body.seats : req.body.seatNumber);
  const problem = seatProblem(bus, seats, { max: bus.numberOfSeats || 100 });
  if (problem) return res.status(409).json({ error: problem });
  if (!bus.isAvailable) return res.status(400).json({ error: "This bus is not available for booking." });

  const updated = await claimSeats(bus._id, seats, "soldSeat");
  if (!updated) return res.status(409).json({ error: "One or more of those seats were just taken." });

  const booking = await Booking.create({
    bus: bus._id,
    owner: bus.owner,
    self: req.ownerauth._id,
    seats,
    seatNumber: seats.join(","),
    passengers: seats.length,
    price: String(Number(bus.fare) * seats.length),
    amount: Number(bus.fare) * seats.length,
    boardingPoints: req.body.boardingPoints ? String(req.body.boardingPoints).slice(0, 80) : undefined,
    busName: bus.name,
    departureTime: bus.departure_time,
    paymentMethod: "COUNTER",
    verification: "payed",
  });

  res.status(201).json({ data: booking, message: "Booking successful", status: "OK" });
};

const VERIFICATION = ["verified", "notverified", "payed"];

exports.changeVerificationStatus = async (req, res) => {
  if (!VERIFICATION.includes(req.body.verification)) {
    return res.status(400).json({ error: `verification must be one of: ${VERIFICATION.join(", ")}` });
  }
  const booking = req.booking;
  booking.verification = req.body.verification;
  await booking.save();
  res.status(200).json({ data: booking, status: "OK" });
};

// DELETE /api/bookings/:bookingId — the bus operator or a superadmin cancels a
// booking and frees its seats. Refunds are handled separately.
exports.deleteBooking = async (req, res) => {
  const booking = req.booking;
  const seats = booking.seats && booking.seats.length ? booking.seats : parseSeats(booking.seatNumber) || [];
  if (booking.bus) await releaseSeats(booking.bus._id, seats);
  await Booking.deleteOne({ _id: booking._id });
  res.status(204).end();
};

// GET /api/bookings/my
exports.getUserBookings = async (req, res) => {
  const bookings = await Booking.find({ user: req.userauth._id })
    .sort({ createdAt: -1 })
    .populate("bus", BUS_FIELDS);
  return res.json(bookings);
};

const toDate = (value) => {
  if (value === undefined || value === null || value === "") return undefined;
  const d = new Date(Number.isFinite(Number(value)) ? Number(value) : value);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

const fail = (res, status, error, extra = {}) => res.status(status).json({ status: "FAILED", error, ...extra });

// POST /api/bookings — creates a passenger booking from a confirmed M-Pesa payment.
exports.postUserBooking = async (req, res) => {
  const { busSlug, seatsInfo, from, to, date, paymentRef } = req.body;

  if (!paymentRef) return fail(res, 402, "Payment is required before booking.");

  const payment = await Payment.findOne({ checkoutRequestId: String(paymentRef), user: req.userauth._id });
  if (!payment) return fail(res, 402, "We couldn't find that payment. Please contact support with your M-Pesa message.");

  // Retrying with the same payment returns the booking already made.
  const existing = await Booking.findOne({ paymentRef: payment.checkoutRequestId }).populate("bus", BUS_FIELDS);
  if (existing) return res.status(200).json(existing);

  try {
    await refreshStatus(payment);
  } catch (err) {
    return fail(res, 502, "We couldn't confirm your payment with M-Pesa yet. Please try again in a moment.");
  }
  if (payment.status !== "paid") {
    return fail(res, 402, payment.status === "failed" ? "This payment was not completed." : "Your payment hasn't been confirmed yet. Please try again in a moment.");
  }

  const bus = await Bus.findOne({ slug: String(busSlug || payment.busSlug || "") });
  if (!bus) return fail(res, 404, "We couldn't find that bus.", { paymentRef: payment.checkoutRequestId });

  const seats = parseSeats(req.body.seats);
  const problem = seatProblem(bus, seats);
  if (problem) return fail(res, 409, `${problem} Your payment reference is ${payment.checkoutRequestId}.`, { paymentRef: payment.checkoutRequestId });

  const price = Number(bus.fare) * seats.length;
  const paid = payment.paidAmount !== undefined ? payment.paidAmount : payment.amount;
  if (!(paid >= price)) {
    return fail(res, 402, `The amount paid (KES ${paid}) doesn't cover these seats (KES ${price}). Please contact support.`, { paymentRef: payment.checkoutRequestId });
  }

  // Use each payment for one booking only, even with simultaneous requests.
  const claimed = await Payment.findOneAndUpdate(
    { _id: payment._id, claimedAt: null, booking: null },
    { $set: { claimedAt: new Date() } },
    { new: true }
  );
  if (!claimed) {
    const again = await Booking.findOne({ paymentRef: payment.checkoutRequestId }).populate("bus", BUS_FIELDS);
    if (again) return res.status(200).json(again);
    return fail(res, 409, "This payment is already being processed. Please refresh in a moment.");
  }

  const updatedBus = await claimSeats(bus._id, seats);
  if (!updatedBus) {
    await Payment.updateOne({ _id: payment._id }, { $unset: { claimedAt: "" } });
    return fail(res, 409, `Sorry, one or more of those seats were just taken. Your payment reference is ${payment.checkoutRequestId}.`, { paymentRef: payment.checkoutRequestId });
  }

  const names = Array.isArray(seatsInfo) ? seatsInfo : [];
  const passengersInfo = seats.map((seat, i) => {
    const info = names.find((p) => Number(p && p.seat) - 1 === seat) || names[i] || {};
    return { seat, name: String(info.name || "").slice(0, 60), idNumber: String(info.id || info.idNumber || "").slice(0, 20) };
  });

  try {
    const booking = await Booking.create({
      user: req.userauth._id,
      bus: bus._id,
      owner: bus.owner,
      seats,
      seatNumber: seats.join(","),
      passengers: seats.length,
      passengersInfo,
      price: String(price),
      amount: price,
      boardingPoints: from ? String(from).slice(0, 80) : undefined,
      from: from ? String(from).slice(0, 80) : undefined,
      to: to ? String(to).slice(0, 80) : undefined,
      travelDate: toDate(bus.journeyDate) || toDate(date),
      departureTime: bus.departure_time,
      busName: bus.name,
      phone: payment.phone,
      paymentMethod: "M_PESA",
      paymentRef: payment.checkoutRequestId,
      mpesaReceipt: payment.receipt,
      verification: "payed",
    });
    await Payment.updateOne({ _id: payment._id }, { $set: { booking: booking._id } });
    await booking.populate("bus", BUS_FIELDS);
    return res.status(201).json(booking);
  } catch (err) {
    await releaseSeats(bus._id, seats);
    await Payment.updateOne({ _id: payment._id }, { $unset: { claimedAt: "" } });
    throw err;
  }
};
