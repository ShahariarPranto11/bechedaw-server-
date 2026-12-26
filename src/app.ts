import cookieParser from "cookie-parser";
import cors from "cors";
import express, {
  type ErrorRequestHandler,
  type Express,
  type Request,
  type Response,
} from "express";
import helmet from "helmet";
import morgan from "morgan";
import { toNodeHandler } from "better-auth/node";
import { connectDB } from "./config/db.js";
import { auth } from "./lib/auth.js";
import { requireAuth } from "./middlewares/auth.middleware.js";
import adminRouter from "./routes/admin.route.js";
import aiRouter from "./routes/ai.route.js";
import analyticsRouter from "./routes/analytics.route.js";
import categoryRouter from "./routes/category.route.js";
import listingRouter from "./routes/listing.route.js";
import orderRouter from "./routes/order.route.js";
import paymentRouter, {
  stripeWebhookHandler,
} from "./routes/payment.route.js";
import reviewRouter from "./routes/review.route.js";
import sellerApplicationRouter from "./routes/seller-application.route.js";
import uploadRouter from "./routes/upload.route.js";
import userRouter from "./routes/user.route.js";

const app: Express = express();

// Trust first reverse proxy (Vercel/Render/Railway) so secure cookies work over HTTPS
app.set("trust proxy", 1);

const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);
app.use(
  cors({
    origin: allowedOrigins.length ? allowedOrigins : ["http://localhost:3000"],
    credentials: true,
  }),
);
app.use(morgan("dev"));

// Ensure MongoDB connection is ready in serverless (Vercel) environments
app.use(async (_req, _res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    next(error);
  }
});

// Better Auth handler MUST be mounted BEFORE express.json()
// Express 5 requires "*splat" instead of bare "*"
app.all("/api/auth/*splat", toNodeHandler(auth));

// Upload route uses its own larger JSON body limit for base64 image payloads
app.use("/api/upload", uploadRouter);

// Stripe webhook requires the raw body BEFORE express.json()
app.post(
  "/api/payments/webhook",
  express.raw({ type: "application/json" }),
  stripeWebhookHandler,
);

app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/", (_req: Request, res: Response) => {
  res.json({
    success: true,
    message: "Bechedaw API server is running",
  });
});

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({
    success: true,
    status: "ok",
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/me", requireAuth, (req: Request, res: Response) => {
  res.json({
    success: true,
    user: req.user,
  });
});

app.use("/api/admin", adminRouter);
app.use("/api/ai", aiRouter);
app.use("/api/analytics", analyticsRouter);
app.use("/api/categories", categoryRouter);
app.use("/api/listings", listingRouter);
app.use("/api/orders", orderRouter);
app.use("/api/payments", paymentRouter);
app.use("/api/reviews", reviewRouter);
app.use("/api/users", userRouter);
app.use("/api/seller-applications", sellerApplicationRouter);

app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});

const errorHandler: ErrorRequestHandler = (
  err: Error & { statusCode?: number },
  _req,
  res,
  _next,
) => {
  const statusCode = err.statusCode || 500;
  res.status(statusCode).json({
    success: false,
    message: err.message || "Internal server error",
  });
};

app.use(errorHandler);

export default app;
