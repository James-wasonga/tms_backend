const Bus = require("../models/Bus");
const Booking = require("../models/Booking");
const _ = require("lodash");
const sharp = require("sharp");
const path = require("path");
const fs = require("fs");
const { checkDateAvailability } = require("../helpers");

// Fields an operator may set on a bus. Ownership, seat inventory and
// availability are managed by the server.
const EDITABLE = [
  "name", "type", "busNumber", "fare", "features", "description", "numberOfSeats", "image",
  "departure_time", "travel", "startLocation", "endLocation", "journeyDate",
  "boardingPoints", "droppingPoints", "seatsConfiguration",
];

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const toList = (value) =>
  typeof value === "string" ? value.split(",").map((s) => s.trim()).filter(Boolean) : value;

const editableFields = (body) => {
  const data = _.pick(body, EDITABLE);
  for (const key of ["boardingPoints", "droppingPoints", "features"]) {
    if (data[key] !== undefined) data[key] = toList(data[key]);
  }
  return data;
};

// Resizes an uploaded image and returns its public path.
const saveImage = async (file) => {
  const output = file.filename.replace(/\.[^.]+$/, ".jpg");
  try {
    await sharp(file.path).resize(800).jpeg({ quality: 82 }).toFile(path.resolve(file.destination, "resized", output));
  } finally {
    fs.unlink(file.path, () => {});
  }
  return "uploads/busimage/resized/" + output;
};

exports.busBySlug = async (req, res, next, slug) => {
  const bus = await Bus.findOne({ slug }).populate("owner", "name role");
  if (!bus) {
    return res.status(400).json({
      status: "FAILED",
      error: "Bus not found"
    });
  }
  req.bus = bus; // adds bus object in req with bus info
  next();
};

exports.read = (req, res) => {
  return res.json(req.bus);
};

exports.getBuses = async (req, res) => {
  const buses = await Bus.find()
    .populate("owner", "name")
    .populate("travel", "name")
    .sort({ createdAt: -1 });

  res.json(buses);
};

exports.getAllAvailableBuses = async (req, res) => {
  const buses = await Bus.find({ isAvailable: true })
    .populate("owner", "name phone")
    .populate("travel", "name")
    .sort({ createdAt: -1 });

  res.json(buses);
};

exports.getAllUnavailableBuses = async (req, res) => {
  const buses = await Bus.find({ isAvailable: false })
    .populate("owner", "name phone")
    .populate("travel", "name")
    .sort({ createdAt: -1 });

  res.json(buses);
};

exports.getAvailableBusesOfOwner = async (req, res) => {
  const buses = await Bus.find({ owner: req.ownerauth, isAvailable: true })
    .populate("owner", "name")
    .populate("travel", "name")
    .sort({ createdAt: -1 });

  res.json(buses);
};

exports.getUnavailableBusesOfOwner = async (req, res) => {
  const buses = await Bus.find({ owner: req.ownerauth, isAvailable: false })
    .populate("owner", "name")
    .populate("travel", "name")
    .sort({ createdAt: -1 });

  res.json(buses);
};

exports.searchBus = async (req, res) => {
  if (_.size(req.query) < 1)
    return res.status(400).json({  status: "FAILED", error: "Invalid query" });

  const { startLocation, endLocation, journeyDate } = req.query;

  const bus = await Bus.find({
    startLocation,
    endLocation,
    journeyDate,
    isAvailable: true
  })
    .populate("travel", "name")
    .populate("startLocation", "name")
    .populate("endLocation", "name");

  return res.json(bus);
};

exports.searchBusByFilter = async (req, res) => {
  const { startLocation, endLocation, journeyDate, travel, type } = req.body;
  const bus = await Bus.find({
    startLocation,
    endLocation,
    journeyDate,
    isAvailable: true,
    travel: { $in: travel },
    type: { $in: type }
  })
    .populate("travel", "name")
    .populate("startLocation", "name")
    .populate("endLocation", "name");
  res.json(bus);
};

exports.create = async (req, res) => {
  if (req.ownerauth.role !== "superadmin" && !req.ownerauth.isVerified) {
    return res.status(403).json({ error: "Your operator account is awaiting approval. You can publish buses once it's approved." });
  }
  // One plate can run on many dates, but not twice at the same date and time.
  const plate = String(req.body.busNumber || "").trim();
  const clash = plate && await Bus.findOne({
    busNumber: new RegExp(`^${escapeRegex(plate)}$`, "i"),
    journeyDate: req.body.journeyDate,
    departure_time: req.body.departure_time,
  });
  if (clash) return res.status(409).json({ error: `${plate} already has a departure on ${req.body.journeyDate} at ${req.body.departure_time}.` });

  const data = editableFields(req.body);
  if (req.file !== undefined) data.image = await saveImage(req.file);

  const bus = new Bus(data);
  bus.seatsAvailable = bus.numberOfSeats || 44;
  bus.isAvailable = checkDateAvailability(bus.journeyDate);
  bus.owner = req.ownerauth._id;

  await bus.save();
  res.json(bus);
};

exports.update = async (req, res) => {
  const data = editableFields(req.body);
  if (req.file !== undefined) data.image = await saveImage(req.file);

  const takenSeats = [...(req.bus.bookedSeat || []), ...(req.bus.soldSeat || [])].map(Number);
  if (data.numberOfSeats !== undefined && takenSeats.length && Number(data.numberOfSeats) <= Math.max(...takenSeats)) {
    return res.status(409).json({ error: `Seat ${Math.max(...takenSeats) + 1} is already booked, so the bus needs at least that many seats.` });
  }

  const bus = _.extend(req.bus, data);
  const taken = new Set(takenSeats.map(String)).size;
  bus.seatsAvailable = Math.max(0, (bus.numberOfSeats || 0) - taken);
  // Operators can pause sales; a departure in the past is never available.
  const wanted = req.body.isAvailable === undefined ? bus.isAvailable : [true, "true"].includes(req.body.isAvailable);
  bus.isAvailable = wanted && checkDateAvailability(bus.journeyDate);

  await bus.save();
  res.json(bus);
};

exports.remove = async (req, res) => {
  const active = await Booking.countDocuments({ bus: req.bus._id, status: { $ne: "cancelled" } });
  if (active > 0) {
    return res.status(409).json({ error: `This bus has ${active} active booking(s). Stop sales instead, or cancel the bookings first.` });
  }
  let bus = req.bus;
  await bus.remove();
  res.json({ message: "Bus removed successfully" });
};

// GET /api/bus/mine — buses the signed-in operator manages (all for a superadmin).
exports.getMyBuses = async (req, res) => {
  const filter = req.ownerauth.role === "superadmin" ? {} : { owner: req.ownerauth._id };
  const buses = await Bus.find(filter).populate("owner", "name").sort({ journeyDate: -1, departure_time: 1 });
  res.json(buses);
};
