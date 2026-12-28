import express, { type ErrorRequestHandler, type Express, type Request } from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import router from "./routes";
import cronRouter from "./routes/cron";
import accountRouter from "./routes/account"; // ← حذف الحساب
import accountDeletionRouter from "./routes/accountDeletion"; // ← بوابة حذف الحساب خارج التطبيق
import { logger } from "./lib/logger";
import { generalLimiter } from "./middleware/rateLimit";
import { clerkMiddleware } from "@clerk/express";
import { clerkProxyMiddleware, CLERK_PROXY_PATH } from "./middleware/clerkProxyMiddleware";

const app: Express = express();
app.set("trust proxy", 1);

app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());

// clerkMiddleware MUST run on every path (including /api/push/notify):
// it only registers/verifies the session context so getAuth() never throws.
// Actual authorization for /api/push/notify stays in requirePushNotifyAuth
// (CRON_SECRET via x-internal-secret, or a forwarded Clerk session).
// /api/push/register remains behind Clerk via its route guards.
// Create clerkMiddleware once (not per-request).
const clerkAuthMiddleware = clerkMiddleware();
app.use(clerkAuthMiddleware);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return { id: req.id, method: req.method, url: req.url?.split("?")[0] };
      },
      res(res) {
        return { statusCode: res.statusCode };
      },
    },
  }),
);

const allowedOrigins = new Set(
  [
    process.env.WEB_APP_ORIGIN,
    process.env.REPLIT_DEV_DOMAIN,
    process.env.REPLIT_DOMAINS,
    "https://getauryx.com",
    "https://www.getauryx.com",
    "https://legal.getauryx.com", // ← بوابة حذف الحساب خارج التطبيق
  ]
    .flatMap((value) => (value ? value.split(",") : []))
    .map((value) => (value.startsWith("http") ? value : `https://${value}`))
    .map((value) => value.replace(/\/+$/, "")),
);

const isLocalDevelopmentOrigin = (origin: string): boolean =>
  /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.has(origin) || isLocalDevelopmentOrigin(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error("origin_not_allowed"));
  },
  credentials: true,
}));

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" },
}));

app.use("/api/subscriptions/webhook", express.raw({ type: "application/json", limit: "1mb", inflate: false }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use("/api/", generalLimiter);
app.use("/api/cron", cronRouter);
app.use("/api/account", accountRouter); // ← حذف الحساب (خلف Clerk + generalLimiter تلقائيًا)
app.use("/api/account-deletion", accountDeletionRouter); // ← بوابة حذف الحساب خارج التطبيق (مسار عمومي، authLimiter داخله)

app.use("/api", router);

app.get('/', (_req: Request, res) => {
  res.json({ status: 'ok', message: 'Auryx API is running 🚀', endpoints: '/api/v1/*' });
});

const corsErrorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (error instanceof Error && error.message === "origin_not_allowed") {
    res.status(403).json({ error: "origin_not_allowed" });
    return;
  }
  next(error);
};

app.use(corsErrorHandler);

export default app;