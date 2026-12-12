const Bus = require("../models/Bus");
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
  const busExists = await Bus.findOne({ busNumber: req.body.busNumber });
  if (busExists) return res.status(403).json({ error: "Bus is already added!" });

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

  const bus = _.extend(req.bus, data);
  const taken = new Set([...(bus.bookedSeat || []), ...(bus.soldSeat || [])].map(String)).size;
  bus.seatsAvailable = Math.max(0, (bus.numberOfSeats || 0) - taken);
  bus.isAvailable = checkDateAvailability(bus.journeyDate);

  await bus.save();
  res.json(bus);
};

exports.remove = async (req, res) => {
  let bus = req.bus;
  await bus.remove();
  res.json({ message: "Bus removed successfully" });
};
