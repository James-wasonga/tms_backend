const express = require("express");
require("express-async-errors");
const cors = require("cors");
require("dotenv").config();
const swaggerUi = require('swagger-ui-express');
const swaggerSpec = require('./swaggerConfig');

const app = express();

// Render and similar hosts sit behind one proxy; needed for per-IP rate limits.
app.set("trust proxy", Number(process.env.TRUST_PROXY || 1));
app.disable("x-powered-by");

// Import methods
const { runEveryMidnight, dbConnection, errorHandler } = require("./helpers");
const logger = require("./helpers/logger");
const runSeed = require("./seeds");

// Database Connection
dbConnection();
runSeed();

// Middlewares
logger(app);
app.use(cors({
  origin: [
    'http://localhost:3000',
    'http://localhost:3001',
    'http://localhost:3002',
    'http://localhost:3003',
    'https://tms.vividinnovations.co.ke',
    /\.vercel\.app$/,
    /\.netlify\.app$/,
    /\.render\.com$/,
  ],
  credentials: true,
  methods: ['GET','POST','PUT','DELETE','PATCH','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization','Accept'],
}));
app.use(express.json({ limit: "100kb" }));
app.use(express.static("public"));
app.use(express.urlencoded({ extended: true, limit: "100kb" }));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.use('/api/payments', require('./routes/payments'));

// Routes
app.get("/", (req, res) => {
   res.send("Welcome to TMS")
});

app.use("/api/auth-owner", require("./routes/auth-owner"));
app.use("/api/auth-user", require("./routes/auth-user"));
app.use("/api/bookings", require("./routes/booking"));
app.use("/api/bus", require("./routes/bus"));
app.use("/api/guests", require("./routes/guest"));
app.use("/api/locations", require("./routes/location"));
app.use("/api/owners", require("./routes/owner"));
app.use("/api/travels", require("./routes/travel"));
app.use("/api/users", require("./routes/user"));
app.use("/api/admin", require("./routes/admin"));
app.use("/api/api-user", require("./routes/user")); // Added to resolve 404 for /api/api-user/* endpoints

app.use((req, res) => res.status(404).json({ status: "FAILED", error: "Not found" }));

// Error handling middleware
app.use(function (err, req, res, next) {
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ status: "FAILED", error: "Invalid JSON body" });
  }
  if (err.name === "MulterError") {
    const message = err.code === "LIMIT_FILE_SIZE" ? "Image must be 5 MB or smaller." : err.message;
    return res.status(400).json({ status: "FAILED", error: message });
  }
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ status: "FAILED", error: err.message });
  }
  if (err.name === "CastError") {
    return res.status(400).json({ status: "FAILED", error: "Invalid id" });
  }
  const message = errorHandler(err);
  if (err.name === "ValidationError" || err.code === 11000) {
    return res.status(400).json({ status: "FAILED", error: message || "Invalid data" });
  }
  return res.status(500).json({ status: "FAILED", error: "Something went wrong!" });
});

// Run every midnight to check if bus departing date has passed
runEveryMidnight();

const port = process.env.PORT || 8085;

app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
});