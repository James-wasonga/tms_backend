const mongoose = require("mongoose");
const Schema = mongoose.Schema;

const passengerSchema = new Schema(
  {
    seat: { type: Number, required: true }, // zero-based seat index, as stored on the bus
    name: { type: String, trim: true, maxlength: 60 },
    idNumber: { type: String, trim: true, maxlength: 20 },
  },
  { _id: false }
);

const bookingSchema = new mongoose.Schema(
  {
    price: {
      type: String
    },
    passengers: {
      type: Number,
      default: 1
    },
    // Comma-separated zero-based seat indexes, e.g. "0,1". Kept for older clients.
    seatNumber: {
      type: String,
      required: true
    },
    seats: [{ type: Number }],
    passengersInfo: [passengerSchema],
    boardingPoints: {
      type: String,
      required: false
    },
    from: { type: String, trim: true, maxlength: 80 },
    to: { type: String, trim: true, maxlength: 80 },
    travelDate: { type: Date },
    departureTime: { type: String, trim: true, maxlength: 32 },
    busName: { type: String, trim: true, maxlength: 60 },
    amount: { type: Number, min: 0 },
    phone: { type: String, trim: true, maxlength: 20 },

    paymentMethod: { type: String, enum: ["M_PESA", "COUNTER"] },
    // M-Pesa CheckoutRequestID; one booking per payment.
    paymentRef: { type: String, trim: true },
    mpesaReceipt: { type: String, trim: true },

    guest: { type: Schema.Types.ObjectId, ref: "Guest" },
    user: { type: Schema.Types.ObjectId, ref: "User" },
    owner: { type: Schema.Types.ObjectId, ref: "Owner" },
    bus: { type: Schema.Types.ObjectId, ref: "Bus" },
    self: {type: Schema.Types.ObjectId, ref: "Owner"},

    // confirmed until an operator cancels it; cancelled bookings keep their record.
    status: { type: String, enum: ["confirmed", "cancelled"], default: "confirmed" },
    cancelledAt: { type: Date },
    cancelReason: { type: String, trim: true, maxlength: 300 },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "Owner" },
    refundStatus: { type: String, enum: ["none", "pending", "refunded"], default: "none" },
    refundNote: { type: String, trim: true, maxlength: 300 },
    checkedInAt: { type: Date },
    checkedInBy: { type: Schema.Types.ObjectId, ref: "Owner" },

    verification: {
      type: String,
      enum: ["verified", "notverified", "payed"],
      default: "notverified"
    }
  },
  { timestamps: true }
);

bookingSchema.index({ paymentRef: 1 }, { unique: true, partialFilterExpression: { paymentRef: { $type: "string" } } });
bookingSchema.index({ user: 1, createdAt: -1 });
bookingSchema.index({ bus: 1 });
bookingSchema.index({ owner: 1, createdAt: -1 });

module.exports = mongoose.model("Booking", bookingSchema);
