const express = require("express");
const path = require("path");
const fs = require("fs");
const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const cookieParser = require("cookie-parser");
const pinoHttp = require("pino-http");

const config = require("./config");
const logger = require("./utils/logger");
const AppError = require("./utils/AppError");
const notFound = require("./middleware/notFound");
const errorHandler = require("./middleware/errorHandler");
const v1Routes = require("./routes/v1");
const swaggerUi = require("swagger-ui-express");
const openapiSpec = require("./docs/openapi");
const {
  client,
  httpRequestCounter,
  httpRequestDuration,
} = require("./config/metrics");

const app = express();

app.set("trust proxy", 1); // one hop: nginx locally, the platform proxy on Render

// --- Request logging: runs FIRST so even rejected requests get logged ------
app.use(
  pinoHttp({
    logger,
    // Never log passwords, tokens or cookies, even by accident.
    redact: [
      "req.body.password",
      "req.headers.authorization",
      "req.headers.cookie",
      'res.headers["set-cookie"]',
    ],
    autoLogging: {
      ignore: (req) => req.url.split("?")[0] === "/health",
    },
  }),
);
app.get("/api/docs.json", (req, res) => res.json(openapiSpec));
app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(openapiSpec));

// --- Security hardening ------------------------------------------------------
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        "img-src": ["'self'", "data:", "https:"],
        "script-src": ["'self'", "https://checkout.razorpay.com"],
        "frame-src": [
          "'self'",
          "https://api.razorpay.com",
          "https://checkout.razorpay.com",
        ],
        "connect-src": ["'self'", "https://lumberjack.razorpay.com"],
        // Only force https on Render. Locally (http://localhost) it would break asset loading.
        "upgrade-insecure-requests": process.env.RENDER ? [] : null,
      },
    },
  }),
);
app.use(cors({ origin: config.frontendUrl, credentials: true }));
app.use(cookieParser());

// --- Metrics: runs on every request -------------------------------------------
app.use((req, res, next) => {
  const start = process.hrtime.bigint();

  res.on("finish", () => {
    const durationInSeconds = Number(process.hrtime.bigint() - start) / 1e9;

    const labels = {
      method: req.method,
      route: req.route?.path || req.path,
      status_code: res.statusCode,
    };

    httpRequestCounter.inc(labels);
    httpRequestDuration.observe(labels, durationInSeconds);
  });

  next();
});

// --- Infrastructure endpoints (unversioned on purpose) -----------------------
// /metrics is opt-in: set ENABLE_METRICS=true locally, leave it unset on Render.
if (process.env.ENABLE_METRICS === "true") {
  app.get("/metrics", async (req, res) => {
    res.set("Content-Type", client.register.contentType);
    res.end(await client.register.metrics());
  });
}

app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok" });
});

// --- Rate limiting on auth routes (brute-force protection) --------------------
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  // Goes through our standard error handler so the shape matches every other error
  handler: (req, res, next) =>
    next(
      new AppError(
        "Too many requests, please try again later",
        429,
        "RATE_LIMITED",
      ),
    ),
});
app.use("/api/v1/auth", authLimiter);

app.use(express.json());

// --- Versioned API ------------------------------------------------------------
app.use("/api/v1", v1Routes);

// --- React app: in production one origin serves the API and the UI ---------
const clientDist = path.join(__dirname, "../../client/dist");
if (fs.existsSync(path.join(clientDist, "index.html"))) {
  app.use(express.static(clientDist, { index: false, maxAge: "1h" }));
  // Any other GET that is not an API, socket, health or metrics path gets the SPA,
  // so refreshing on a deep link like /venues/123 works.
  app.get(/^\/(?!api(\/|$)|socket\.io(\/|$)|health$|metrics$).*/, (req, res) =>
    res.sendFile(path.join(clientDist, "index.html")),
  );
} else {
  // Dev (no client build): keep the old JSON root
  app.get("/", (req, res) => {
    res.json({
      message: "BookMyVenue API working",
      currentVersion: "v1",
      base: "/api/v1",
    });
  });
}

// Must be LAST: notFound first, then the error handler
app.use(notFound);
app.use(errorHandler);

module.exports = app;
