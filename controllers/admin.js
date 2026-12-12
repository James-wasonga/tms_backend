const Booking = require("../models/Booking");
const Bus = require("../models/Bus");
const Payment = require("../models/Payment");
const { todayInKenya } = require("../helpers/misc");

const TZ = "Africa/Nairobi";

// Booking value: newer bookings store a number, older ones a price string.
const AMOUNT = { $ifNull: ["$amount", { $convert: { input: "$price", to: "double", onError: 0, onNull: 0 } }] };

const kenyaDay = (offsetDays) => {
  const [y, m, d] = todayInKenya().split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + offsetDays)).toISOString().slice(0, 10);
};

// GET /api/admin/stats — dashboard figures. Operators see their own buses;
// a superadmin sees everything.
exports.stats = async (req, res) => {
  const isAdmin = req.ownerauth.role === "superadmin";
  const busFilter = isAdmin ? {} : { owner: req.ownerauth._id };
  const busIds = isAdmin ? null : await Bus.find(busFilter).distinct("_id");
  const bookingScope = busIds ? { bus: { $in: busIds } } : {};
  const live = { ...bookingScope, status: { $ne: "cancelled" } };

  const today = todayInKenya();
  const from14 = kenyaDay(-13);
  // Start of the window in UTC (Kenya is UTC+3).
  const since = new Date(`${from14}T00:00:00+03:00`);

  const [totals, todayTotals, daily, routes, recent, pendingRefunds, buses] = await Promise.all([
    Booking.aggregate([
      { $match: live },
      { $group: { _id: null, bookings: { $sum: 1 }, seats: { $sum: { $ifNull: ["$passengers", 1] } }, revenue: { $sum: AMOUNT } } },
    ]),
    Booking.aggregate([
      { $match: { ...live, createdAt: { $gte: new Date(`${today}T00:00:00+03:00`) } } },
      { $group: { _id: null, bookings: { $sum: 1 }, seats: { $sum: { $ifNull: ["$passengers", 1] } }, revenue: { $sum: AMOUNT } } },
    ]),
    Booking.aggregate([
      { $match: { ...live, createdAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: TZ } }, bookings: { $sum: 1 }, revenue: { $sum: AMOUNT } } },
    ]),
    Booking.aggregate([
      { $match: { ...live, from: { $exists: true, $ne: "" }, to: { $exists: true, $ne: "" } } },
      { $group: { _id: { from: "$from", to: "$to" }, bookings: { $sum: 1 }, revenue: { $sum: AMOUNT } } },
      { $sort: { bookings: -1 } },
      { $limit: 5 },
    ]),
    Booking.find(bookingScope)
      .sort({ createdAt: -1 })
      .limit(8)
      .populate("bus", "name slug departure_time journeyDate")
      .populate("user", "name phone"),
    Booking.countDocuments({ ...bookingScope, refundStatus: "pending" }),
    Bus.find({ ...busFilter, journeyDate: { $gte: today } }).select("name slug busNumber departure_time journeyDate numberOfSeats bookedSeat soldSeat isAvailable boardingPoints droppingPoints"),
  ]);

  const byDay = new Map(daily.map((d) => [d._id, d]));
  const days = Array.from({ length: 14 }, (_, i) => {
    const date = kenyaDay(i - 13);
    const d = byDay.get(date);
    return { date, bookings: d ? d.bookings : 0, revenue: d ? Math.round(d.revenue) : 0 };
  });

  const taken = (b) => new Set([...(b.bookedSeat || []), ...(b.soldSeat || [])].map(String)).size;
  const upcoming = buses.filter((b) => b.isAvailable);
  const seatsTotal = upcoming.reduce((n, b) => n + (b.numberOfSeats || 0), 0);
  const seatsTaken = upcoming.reduce((n, b) => n + taken(b), 0);
  const todaysDepartures = buses
    .filter((b) => b.journeyDate === today)
    .map((b) => ({
      name: b.name, slug: b.slug, busNumber: b.busNumber, departure_time: b.departure_time, isAvailable: b.isAvailable,
      from: (b.boardingPoints || [])[0], to: (b.droppingPoints || []).slice(-1)[0],
      seats: b.numberOfSeats || 0, taken: taken(b),
    }));

  const t = totals[0] || { bookings: 0, seats: 0, revenue: 0 };
  const td = todayTotals[0] || { bookings: 0, seats: 0, revenue: 0 };

  let payments = null;
  if (isAdmin) {
    const last24 = new Date(Date.now() - 24 * 3600 * 1000);
    const rows = await Payment.aggregate([{ $match: { createdAt: { $gte: last24 } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]);
    payments = rows.reduce((acc, r) => ({ ...acc, [r._id]: r.n }), { pending: 0, paid: 0, failed: 0 });
    // Paid but never turned into a booking: needs a refund or manual booking.
    payments.unbooked = await Payment.countDocuments({ status: "paid", booking: null, createdAt: { $lt: new Date(Date.now() - 10 * 60 * 1000) } });
  }

  res.json({
    scope: isAdmin ? "all" : "operator",
    totals: { bookings: t.bookings, seats: t.seats, revenue: Math.round(t.revenue) },
    today: { bookings: td.bookings, seats: td.seats, revenue: Math.round(td.revenue) },
    upcoming: { departures: upcoming.length, seatsTotal, seatsTaken, occupancy: seatsTotal ? seatsTaken / seatsTotal : 0 },
    pendingRefunds,
    payments,
    days,
    topRoutes: routes.map((r) => ({ from: r._id.from, to: r._id.to, bookings: r.bookings, revenue: Math.round(r.revenue) })),
    todaysDepartures,
    recent,
  });
};

// GET /api/admin/payments — every M-Pesa payment (superadmin).
exports.payments = async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = String(req.query.status);
  const payments = await Payment.find(filter)
    .sort({ createdAt: -1 })
    .limit(1000)
    .populate("user", "name email phone")
    .populate("booking", "_id status")
    .lean();
  const slugs = [...new Set(payments.map((p) => p.busSlug).filter(Boolean))];
  const buses = await Bus.find({ slug: { $in: slugs } }).select("slug name busNumber journeyDate departure_time boardingPoints droppingPoints").lean();
  const bySlug = new Map(buses.map((b) => [b.slug, b]));
  res.json(payments.map((p) => {
    const b = bySlug.get(p.busSlug);
    return b ? { ...p, bus: { name: b.name, busNumber: b.busNumber, journeyDate: b.journeyDate, departure_time: b.departure_time, from: (b.boardingPoints || [])[0], to: (b.droppingPoints || []).slice(-1)[0] } } : p;
  }));
};
