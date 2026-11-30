import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { Express } from "express";
import helmet from "helmet";
import path from "path";
import pinoHttp from "pino-http";
import swaggerUi from "swagger-ui-express";
import { isDatabaseConnected } from "./config/database";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { clearResetOutbox, getLastResetUrl } from "./config/mailer";
import passport from "./config/passport";
import { swaggerSpec, swaggerUiAssets } from "./config/swagger";
import { resetDatabase } from "./db/reset";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import { apiLimiter } from "./middleware/rate-limit";
import { storageDriver, uploadsDir } from "./modules/uploads/upload.service";
import routes from "./routes/index";
import { asyncHandler } from "./utils/async-handler";

/**
 * Answers without touching the database, so frequent uptime checks do not keep
 * a scale-to-zero database awake. `api/index.ts` skips its connection gate for
 * this path too.
 */
export const LIVENESS_PATH = "/health/live";

export function createApp(): Express {
  const app = express();

  // Vercel (and any reverse proxy) sits in front of this app. Without this,
  // req.ip is the proxy's address, so every client shares one rate-limit
  // bucket: one attacker exhausts authLimiter's 20 attempts for everyone.
  app.set("trust proxy", 1);

  app.use(helmet());
  app.use(compression());
  app.use(pinoHttp({ logger }));

  /**
   * An explicit allowlist, echoing back the caller's own origin only when it
   * is on the list. The previous version always answered with the single
   * configured ORIGIN_URL regardless of who asked, so the moment a second
   * legitimate origin existed (localhost alongside a deployed frontend) it
   * was blocked, and its IGNORE_ORIGINS escape hatch fixed that locally by
   * allowing *every* origin instead. `credentials: true` means a wildcard is
   * never an option here, so the list has to be real.
   *
   * Requests with no Origin header at all (curl, server-to-server, same-origin
   * navigations) are allowed through: CORS is a browser mechanism and there is
   * nothing to protect when no browser origin is involved.
   */
  const allowedOrigins = new Set([env.ORIGIN_URL, ...env.CORS_ORIGINS]);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, origin ?? true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
      allowedHeaders: ["Set-Cookie", "Content-Type"],
    }),
  );

  // Text only. Images never travel in a JSON body: an event cover is uploaded to
  // object storage and the event keeps its link (DB-1), so nothing here needs
  // more than a few hundred kilobytes. A small ceiling keeps one request from
  // exhausting memory (S-4).
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: false }));
  app.use(cookieParser());
  app.use(passport.initialize());

  app.use(apiLimiter);

  // Uploaded event covers when images go to local disk (development and test;
  // a deployment with a Blob token serves them from Blob). Helmet's default
  // same-origin resource policy would stop the web app, on another origin,
  // from showing them. Files are named by random id and never change, so they
  // cache for good.
  if (storageDriver() === "local") {
    app.use(
      "/uploads/files",
      (_req, res, next) => {
        res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        next();
      },
      express.static(uploadsDir(), {
        index: false,
        dotfiles: "deny",
        immutable: true,
        maxAge: "1y",
      }),
    );
  }

  app.get("/", (_req, res) => {
    res.send("HELLO FROM API");
  });

  app.get(LIVENESS_PATH, (_req, res) => {
    res.json({ status: "ok" });
  });

  // Reports the real database state. A down database answers 503, so a free
  // uptime monitor pointed at this URL alerts without any extra service (O-5).
  app.get(
    "/health",
    asyncHandler(async (_req, res) => {
      const connected = await isDatabaseConnected();
      res.status(connected ? 200 : 503).json({
        status: connected ? "ok" : "unavailable",
        postgres: connected ? "connected" : "disconnected",
      });
    }),
  );

  /**
   * Test-only, gated behind NODE_ENV==="test" so it can never exist in a
   * real deployment. Wipes every PostgreSQL table
   * — Playwright's global setup calls this between spec files instead of
   * restarting the whole e2e server, the same isolation Jest's own
   * `afterEach` gets for free from an in-process app. See
   * apps/api/tests/e2e/server.ts and docs/specs/testing.md (apps/web).
   * apiLimiter above already `skip`s for NODE_ENV==="test", so this isn't
   * rate-limited either.
   */
  if (env.NODE_ENV === "test") {
    app.post("/__test__/reset", async (_req, res) => {
      await resetDatabase();
      clearResetOutbox();
      res.status(204).end();
    });

    /**
     * Reads the captured reset URL so Playwright can complete a full
     * forgot/reset-password journey without a real mail provider.
     */
    app.get("/__test__/last-reset-url", (req, res) => {
      const to = String(req.query.email ?? "");
      const resetUrl = getLastResetUrl(to);
      if (!resetUrl) {
        res
          .status(404)
          .json({ message: "No reset email captured for this address yet." });
        return;
      }
      res.json({ resetUrl });
    });
  }

  // Local development helper for inspecting a captured password-reset link.
  // Keep it loopback-only: reset tokens must not be readable over a network.
  if (env.NODE_ENV === "development") {
    app.get("/__dev__/last-reset-url", (req, res) => {
      const remoteAddress = req.socket.remoteAddress ?? "";
      const isLoopback =
        remoteAddress === "::1" ||
        remoteAddress === "127.0.0.1" ||
        remoteAddress.startsWith("::ffff:127.");

      if (!isLoopback) {
        res.sendStatus(404);
        return;
      }

      const to = String(req.query.email ?? "");
      const resetUrl = getLastResetUrl(to);
      if (!resetUrl) {
        res
          .status(404)
          .json({ message: "No reset email captured for this address yet." });
        return;
      }
      res.json({ resetUrl });
    });
  }

  // Each file is named here so that the Vercel build ships it with the function:
  // it cannot see the folder swagger-ui-express serves them from. `root` is
  // needed because pnpm's path contains a dot folder, which `sendFile` refuses.
  for (const file of swaggerUiAssets) {
    app.get(`/docs/${path.basename(file)}`, (_req, res) => {
      res.sendFile(path.basename(file), { root: path.dirname(file) });
    });
  }

  app.use("/docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

  app.use(routes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

/**
 * Vercel's zero-config detection recognises `src/app.ts` as an Express
 * entrypoint (the build fails without one that imports express) and runs it
 * directly for `GET /`. That needs a default export that is a handler, or the
 * root URL answers 500 `FUNCTION_INVOCATION_FAILED`. Every other path goes
 * through `api/index.ts`, which also waits for the database. The root route
 * needs no database, so this handler does not.
 */
let rootApp: Express | undefined;
export default function handler(
  req: express.Request,
  res: express.Response,
): void {
  rootApp ??= createApp();
  rootApp(req, res);
}
