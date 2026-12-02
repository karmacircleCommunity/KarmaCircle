import "dotenv/config";
import { IncomingMessage, ServerResponse } from "http";
import { LIVENESS_PATH, createApp } from "../src/app";
import { createConnectionGate } from "../src/config/database";
import { initSentry } from "../src/config/sentry";

initSentry();
const app = createApp();

const ensureConnected = createConnectionGate();

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  try {
    // The liveness check must not wake the database.
    if (req.url?.split("?")[0] !== LIVENESS_PATH) await ensureConnected();
  } catch {
    // The failure is already logged by `connectToDatabase`. Answer this request
    // plainly and let the next one try the connection again.
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ message: "Service temporarily unavailable" }));
    return;
  }

  app(req, res);
}
