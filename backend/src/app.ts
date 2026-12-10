import path from "node:path";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { config } from "./config.js";
import { requestLogger } from "./middleware/requestLogger.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { apiRouter } from "./routes/index.js";

export function createApp() {
  const app = express();

  // Behind a reverse proxy / load balancer, trust X-Forwarded-For so rate
  // limiting sees the real client IP. Leave off when exposed directly.
  if (config.trustProxy) app.set("trust proxy", 1);

  app.use(helmet());
  app.use(
    cors({
      origin: true,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "5mb" }));
  app.use(requestLogger);

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", env: config.env });
  });

  app.use("/api", apiRouter);

  // Single-container mode: serve the built frontend from STATIC_DIR (unset in local dev).
  const staticDir = process.env.STATIC_DIR;
  if (staticDir) {
    const root = path.resolve(staticDir);
    app.use(express.static(root, { index: false, maxAge: "1h" }));
    // SPA fallback: non-API GET requests return index.html so react-router can handle them.
    app.get(/^\/(?!api\/|api$|health$).*/, (_req, res) => {
      res.sendFile(path.join(root, "index.html"));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
