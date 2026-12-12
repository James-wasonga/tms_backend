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

const LIST_LIMIT = 2000;

exports.getAllBookings = async (req, res) => {
  const bookings = await Booking.find({})
    .sort({ createdAt: -1 })
    .limit(LIST_LIMIT)
    .populate("bus", BUS_FIELDS)
    .populate("owner self cancelledBy checkedInBy", "name email")
    .populate("user guest", "name email phone");
  res.status(200).json({ data: bookings, status: "OK" });
};

exports.getOwnerBookings = async (req, res) => {
  const bookings = await Booking.find({ owner: req.ownerauth._id })
    .sort({ createdAt: -1 })
    .limit(LIST_LIMIT)
    .populate("bus", BUS_FIELDS)
    .populate("self cancelledBy checkedInBy", "name email")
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

  const clean = (v, n) => (v === undefined || v === null ? undefined : String(v).trim().slice(0, n) || undefined);
  const name = clean(req.body.passengerName, 60);
  const phone = clean(req.body.phone, 20);
  const from = clean(req.body.from, 80) || (bus.boardingPoints || [])[0];
  const to = clean(req.body.to, 80) || (bus.droppingPoints || []).slice(-1)[0];

  const booking = await Booking.create({
    bus: bus._id,
    owner: bus.owner,
    self: req.ownerauth._id,
    passengersInfo: seats.map((seat, i) => ({ seat, name: i === 0 ? name : undefined })),
    phone,
    from,
    to,
    travelDate: toDate(bus.journeyDate),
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
const REFUND = ["none", "pending", "refunded"];

const reloadBooking = (id) =>
  Booking.findById(id)
    .populate("bus", BUS_FIELDS)
    .populate("owner self cancelledBy checkedInBy", "name email")
    .populate("user guest", "name email phone");

// PATCH /api/bookings/:bookingId — operator updates: check-in, refund status,
// or the legacy verification flag.
exports.changeVerificationStatus = async (req, res) => {
  const booking = req.booking;
  const { verification, checkedIn, refundStatus, refundNote } = req.body;

  if (verification !== undefined) {
    if (!VERIFICATION.includes(verification)) {
      return res.status(400).json({ error: `verification must be one of: ${VERIFICATION.join(", ")}` });
    }
    booking.verification = verification;
  }

  if (checkedIn !== undefined) {
    if (booking.status === "cancelled") return res.status(409).json({ error: "This booking was cancelled." });
    booking.checkedInAt = checkedIn ? booking.checkedInAt || new Date() : undefined;
    booking.checkedInBy = checkedIn ? req.ownerauth._id : undefined;
  }

  if (refundStatus !== undefined) {
    if (!REFUND.includes(refundStatus)) {
      return res.status(400).json({ error: `refundStatus must be one of: ${REFUND.join(", ")}` });
    }
    booking.refundStatus = refundStatus;
  }
  if (refundNote !== undefined) booking.refundNote = String(refundNote).slice(0, 300);

  await booking.save();
  res.status(200).json({ data: await reloadBooking(booking._id), status: "OK" });
};

// Cancels a booking: frees its seats and keeps the record. Paid M-Pesa
// bookings are marked as awaiting a refund.
const cancelBooking = async (req, res) => {
  const booking = req.booking;
  if (booking.status === "cancelled") return res.status(409).json({ error: "This booking is already cancelled." });

  const seats = booking.seats && booking.seats.length ? booking.seats : parseSeats(booking.seatNumber) || [];
  if (booking.bus) await releaseSeats(booking.bus._id, seats);

  booking.status = "cancelled";
  booking.cancelledAt = new Date();
  booking.cancelledBy = req.ownerauth._id;
  booking.cancelReason = String((req.body && req.body.reason) || "").slice(0, 300) || undefined;
  if (booking.paymentMethod === "M_PESA" && booking.refundStatus === "none") booking.refundStatus = "pending";
  await booking.save();

  res.status(200).json({ data: await reloadBooking(booking._id), status: "OK" });
};

exports.cancelBooking = cancelBooking;
// DELETE kept for older clients; it cancels rather than erasing the record.
exports.deleteBooking = cancelBooking;

// Buses an operator may see bookings for (all of them for a superadmin).
const busScope = async (owner) => (owner.role === "superadmin" ? null : Bus.find({ owner: owner._id }).distinct("_id"));

// GET /api/bookings/bus/:busSlug — passenger manifest for one departure.
exports.getBusManifest = async (req, res) => {
  const bookings = await Booking.find({ bus: req.bus._id })
    .sort({ createdAt: 1 })
    .populate("self checkedInBy", "name")
    .populate("user guest", "name email phone");
  res.json({ bus: req.bus, bookings });
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// GET /api/bookings/lookup/:code — find a booking by ticket number (ML-XXXXXXXX),
// booking id, M-Pesa receipt or payment reference.
exports.lookupBooking = async (req, res) => {
  const raw = String(req.params.code || "").trim();
  let code = raw.replace(/^ML-?/i, "");
  // QR codes on tickets hold JSON with the booking id in "b".
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.b) code = String(parsed.b);
  } catch (e) { /* not a QR payload */ }
  if (code.length < 6) return res.status(400).json({ error: "Enter the ticket number, e.g. ML-1A2B3C4D." });

  const or = [{ paymentRef: code }, { mpesaReceipt: code.toUpperCase() }];
  if (/^[a-f0-9]{24}$/i.test(code)) or.push({ _id: code });
  if (/^[a-f0-9]{6,23}$/i.test(code)) {
    or.push({ $expr: { $regexMatch: { input: { $toString: "$_id" }, regex: `${escapeRegex(code.toLowerCase())}$` } } });
  }
  const filter = { $or: or };
  const scope = await busScope(req.ownerauth);
  if (scope) filter.bus = { $in: scope };

  const bookings = await Booking.find(filter)
    .limit(5)
    .populate("bus", BUS_FIELDS)
    .populate("checkedInBy", "name")
    .populate("user guest", "name email phone");
  if (bookings.length === 0) return res.status(404).json({ error: "No booking found for that ticket." });
  res.json({ data: bookings });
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
