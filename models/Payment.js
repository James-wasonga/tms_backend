const mongoose = require("mongoose");
const Schema = mongoose.Schema;

// One M-Pesa STK push. Created when the prompt is sent, updated by Safaricom's
// callback or a status query, and linked to the booking it paid for.
const paymentSchema = new mongoose.Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    checkoutRequestId: { type: String, required: true, unique: true },
    merchantRequestId: { type: String },
    phone: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    busSlug: { type: String },
    seats: [{ type: Number }],
    status: {
      type: String,
      enum: ["pending", "paid", "failed"],
      default: "pending",
    },
    resultCode: { type: String },
    resultDesc: { type: String },
    receipt: { type: String },
    paidAmount: { type: Number },
    // Set while a booking is being created from this payment, so it is used once.
    claimedAt: { type: Date },
    booking: { type: Schema.Types.ObjectId, ref: "Booking" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Payment", paymentSchema);
