const axios = require("axios");
const nodeMailer = require("nodemailer");

const BREVO_URL = process.env.BREVO_API_URL || "https://api.brevo.com/v3/smtp/email";

const brevoReady = () => Boolean(process.env.BREVO_API_KEY && process.env.EMAIL_FROM);
const gmailReady = () => Boolean(process.env.GOOGLE_EMAIL && process.env.GOOGLE_PASSWORD);

// Sends over HTTPS. Needed on hosts that block SMTP, such as Render's free plan.
const sendWithBrevo = ({ fromName, to, subject, text, html }) =>
  axios.post(
    BREVO_URL,
    {
      sender: { name: fromName, email: process.env.EMAIL_FROM },
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    },
    { headers: { "api-key": process.env.BREVO_API_KEY }, timeout: 15000 }
  );

const sendWithGmail = ({ fromName, to, subject, text, html }) =>
  nodeMailer
    .createTransport({
      host: "smtp.gmail.com",
      port: 587,
      secure: false,
      requireTLS: true,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      auth: { user: process.env.GOOGLE_EMAIL, pass: process.env.GOOGLE_PASSWORD },
    })
    .sendMail({ from: `"${fromName}" <${process.env.GOOGLE_EMAIL}>`, to, subject, text, html });

exports.emailConfigured = () => brevoReady() || gmailReady();

// Resolves to true once the mail service accepts the message, false if it didn't.
exports.sendEmail = async (message) => {
  try {
    if (brevoReady()) await sendWithBrevo(message);
    else if (gmailReady()) await sendWithGmail(message);
    else throw new Error("email is not set up (BREVO_API_KEY and EMAIL_FROM)");
    return true;
  } catch (err) {
    const detail = err.response ? `${err.response.status} ${JSON.stringify(err.response.data)}` : err.message;
    console.error(`Problem sending email: ${detail}`);
    return false;
  }
};
