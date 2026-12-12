const Bus = require("../models/Bus");
const Payment = require("../models/Payment");
const mpesa = require("../helpers/mpesa");
const { normaliseKenyanPhone } = require("../helpers/misc");
const { parseSeats, seatProblem } = require("../helpers/seats");

// Records a Daraja result (from the callback or a status query) on a payment.
const applyResult = async (payment, { code, desc, receipt, amount }) => {
  if (payment.status === "paid") return payment;
  payment.resultCode = String(code);
  payment.resultDesc = desc;
  payment.status = String(code) === "0" ? "paid" : "failed";
  if (receipt) payment.receipt = receipt;
  if (amount !== undefined) payment.paidAmount = Number(amount);
  await payment.save();
  return payment;
};

// Confirms a payment with Safaricom if we haven't heard back yet.
// Returns the payment, with status pending, paid or failed.
const refreshStatus = async (payment) => {
  if (payment.status !== "pending") return payment;
  const result = await mpesa.stkQuery(payment.checkoutRequestId);
  if (result.pending || result.ResultCode === undefined) return payment;
  return applyResult(payment, { code: result.ResultCode, desc: result.ResultDesc });
};

exports.refreshStatus = refreshStatus;

// POST /api/payments/mpesa-stk
exports.stkPush = async (req, res) => {
  const missing = mpesa.missingConfig();
  if (missing.length > 0) {
    console.error("[MPESA] Missing configuration:", missing.join(", "));
    return res.status(503).json({ error: "M-Pesa payments are not available right now. Please try again later." });
  }

  const phone = normaliseKenyanPhone(req.body.phone);
  if (!phone) return res.status(400).json({ error: "Enter a valid Safaricom number, e.g. 0712 345 678." });

  // The price comes from the bus fare when the client says what it is paying
  // for. Bookings are checked against the bus fare either way.
  let amount = Math.ceil(Number(req.body.amount));
  let busSlug;
  let seats = [];
  if (req.body.busSlug) {
    const bus = await Bus.findOne({ slug: String(req.body.busSlug) });
    if (!bus) return res.status(404).json({ error: "We couldn't find that bus. Please search again." });
    seats = parseSeats(req.body.seats);
    const problem = seatProblem(bus, seats);
    if (problem) return res.status(409).json({ error: problem });
    busSlug = bus.slug;
    amount = Math.ceil(Number(bus.fare) * seats.length);
  }
  if (!Number.isFinite(amount) || amount < 1) return res.status(400).json({ error: "Invalid payment amount." });

  const from = String(req.body.from || "").slice(0, 40);
  const to = String(req.body.to || "").slice(0, 40);

  try {
    const data = await mpesa.stkPush({ phone, amount, reference: "MOVELINK", description: "Bus ticket" });
    if (String(data.ResponseCode) !== "0" || !data.CheckoutRequestID) {
      return res.status(502).json({ error: data.errorMessage || data.ResponseDescription || "M-Pesa didn't accept the request." });
    }
    await Payment.create({
      user: req.userauth._id,
      checkoutRequestId: data.CheckoutRequestID,
      merchantRequestId: data.MerchantRequestID,
      phone,
      amount,
      busSlug,
      seats,
    });
    console.log(`[MPESA] STK push sent ${data.CheckoutRequestID} KES ${amount} ${from} -> ${to}`);
    return res.json({
      ResponseCode: data.ResponseCode,
      ResponseDescription: data.ResponseDescription,
      CustomerMessage: data.CustomerMessage,
      CheckoutRequestID: data.CheckoutRequestID,
      MerchantRequestID: data.MerchantRequestID,
      amount,
    });
  } catch (err) {
    const details = err.response && err.response.data;
    console.error("[MPESA] STK push failed:", err.response ? err.response.status : "", details || err.message);
    return res.status(502).json({
      error: (details && (details.errorMessage || details.error_description)) || "We couldn't send the M-Pesa request. Please try again.",
    });
  }
};

// POST /api/payments/mpesa-callback — called by Safaricom.
exports.callback = async (req, res) => {
  // Always acknowledge, otherwise Safaricom keeps retrying.
  res.json({ ResultCode: 0, ResultDesc: "Accepted" });

  try {
    const result = req.body && req.body.Body && req.body.Body.stkCallback;
    if (!result || !result.CheckoutRequestID) return;
    const payment = await Payment.findOne({ checkoutRequestId: result.CheckoutRequestID });
    if (!payment) return;

    const items = (result.CallbackMetadata && result.CallbackMetadata.Item) || [];
    const value = (name) => (items.find((i) => i.Name === name) || {}).Value;
    await applyResult(payment, {
      code: result.ResultCode,
      desc: result.ResultDesc,
      receipt: value("MpesaReceiptNumber"),
      amount: value("Amount"),
    });
    console.log(`[MPESA] Callback ${result.CheckoutRequestID}: ${result.ResultCode} ${result.ResultDesc}`);
  } catch (err) {
    console.error("[MPESA] Callback error:", err.message);
  }
};

// GET /api/payments/mpesa-status/:checkoutRequestId
// Same shape as Daraja's query: ResultCode is absent while still pending.
exports.status = async (req, res) => {
  const payment = await Payment.findOne({ checkoutRequestId: req.params.checkoutRequestId, user: req.userauth._id });
  if (!payment) return res.status(404).json({ error: "Payment not found." });

  try {
    await refreshStatus(payment);
  } catch (err) {
    console.error("[MPESA] Status query failed:", err.response ? err.response.data : err.message);
    return res.status(502).json({ error: "We couldn't check the payment status. Please try again." });
  }

  if (payment.status === "pending") return res.json({ pending: true });
  return res.json({
    ResultCode: payment.resultCode,
    ResultDesc: payment.resultDesc,
    CheckoutRequestID: payment.checkoutRequestId,
    MpesaReceiptNumber: payment.receipt,
  });
};
