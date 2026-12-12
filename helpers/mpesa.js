const axios = require("axios");

// Safaricom Daraja client. MPESA_ENV=production switches to the live API;
// anything else uses the sandbox.
const baseUrl = () => {
  if (process.env.MPESA_BASE_URL) return process.env.MPESA_BASE_URL.replace(/\/$/, "");
  return process.env.MPESA_ENV === "production"
    ? "https://api.safaricom.co.ke"
    : "https://sandbox.safaricom.co.ke";
};

const REQUIRED = ["MPESA_CONSUMER_KEY", "MPESA_CONSUMER_SECRET", "MPESA_SHORTCODE", "MPESA_PASSKEY", "MPESA_CALLBACK_URL"];

exports.missingConfig = () => REQUIRED.filter((k) => !process.env[k] || !process.env[k].trim());

let cachedToken = null;
let tokenExpiresAt = 0;

const getToken = async () => {
  if (cachedToken && Date.now() < tokenExpiresAt) return cachedToken;
  const key = process.env.MPESA_CONSUMER_KEY.trim();
  const secret = process.env.MPESA_CONSUMER_SECRET.trim();
  const auth = Buffer.from(`${key}:${secret}`).toString("base64");
  const res = await axios.get(`${baseUrl()}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${auth}` },
    timeout: 15000,
  });
  cachedToken = res.data.access_token;
  const ttl = Number(res.data.expires_in) || 3599;
  tokenExpiresAt = Date.now() + (ttl - 60) * 1000;
  return cachedToken;
};

// Daraja expects the timestamp in Kenyan time: YYYYMMDDHHmmss.
const timestamp = () => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).formatToParts(new Date()).reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return `${parts.year}${parts.month}${parts.day}${hour}${parts.minute}${parts.second}`;
};

const credentials = () => {
  const shortcode = process.env.MPESA_SHORTCODE.trim();
  const ts = timestamp();
  const password = Buffer.from(`${shortcode}${process.env.MPESA_PASSKEY.trim()}${ts}`).toString("base64");
  return { shortcode, ts, password };
};

exports.stkPush = async ({ phone, amount, reference, description }) => {
  const token = await getToken();
  const { shortcode, ts, password } = credentials();
  const res = await axios.post(
    `${baseUrl()}/mpesa/stkpush/v1/processrequest`,
    {
      BusinessShortCode: shortcode,
      Password: password,
      Timestamp: ts,
      // Use CustomerBuyGoodsOnline with MPESA_PARTY_B set to the till number for a till.
      TransactionType: process.env.MPESA_TRANSACTION_TYPE || "CustomerPayBillOnline",
      Amount: amount,
      PartyA: phone,
      PartyB: (process.env.MPESA_PARTY_B || shortcode).trim(),
      PhoneNumber: phone,
      CallBackURL: process.env.MPESA_CALLBACK_URL.trim(),
      AccountReference: String(reference).slice(0, 12),
      TransactionDesc: String(description || "Bus ticket").slice(0, 13),
    },
    { headers: { Authorization: `Bearer ${token}` }, timeout: 20000 }
  );
  return res.data;
};

// Returns Daraja's query response, or { pending: true } while the payment is
// still being processed (Daraja answers that case with an error).
exports.stkQuery = async (checkoutRequestId) => {
  const token = await getToken();
  const { shortcode, ts, password } = credentials();
  try {
    const res = await axios.post(
      `${baseUrl()}/mpesa/stkpushquery/v1/query`,
      { BusinessShortCode: shortcode, Password: password, Timestamp: ts, CheckoutRequestID: checkoutRequestId },
      { headers: { Authorization: `Bearer ${token}` }, timeout: 15000 }
    );
    return res.data;
  } catch (err) {
    const data = err.response && err.response.data;
    if (data && (data.errorCode === "500.001.1001" || /processed/i.test(data.errorMessage || ""))) {
      return { pending: true };
    }
    throw err;
  }
};
