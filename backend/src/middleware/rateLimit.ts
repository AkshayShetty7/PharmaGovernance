import type { NextFunction, Request, Response } from "express";
import { TooManyRequestsError } from "../utils/errors.js";

export function rateLimit(opts: {
  name: string;
  windowMs: number;
  max: number;
}) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  const sweep = setInterval(
    () => {
      const now = Date.now();
      for (const [key, bucket] of hits)
        if (bucket.resetAt <= now) hits.delete(key);
    },
    Math.max(opts.windowMs, 60_000),
  );
  sweep.unref();

  return function rateLimitMiddleware(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    const key = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const now = Date.now();
    let bucket = hits.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + opts.windowMs };
      hits.set(key, bucket);
    }
    bucket.count += 1;

    const remaining = Math.max(0, opts.max - bucket.count);
    const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
    res.setHeader("RateLimit-Limit", String(opts.max));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(retryAfter));

    if (bucket.count > opts.max) {
      res.setHeader("Retry-After", String(retryAfter));
      next(
        new TooManyRequestsError(
          `Too many ${opts.name} requests — try again in ${retryAfter}s.`,
          retryAfter,
        ),
      );
      return;
    }
    next();
  };
}

const minutes = (n: number) => n * 60_000;
const envInt = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

/** New change requests / re-analyses: each one is a full LLM analysis. */
export const analysisLimiter = rateLimit({
  name: "analysis",
  windowMs: minutes(15),
  max: envInt("RATE_LIMIT_ANALYSIS_PER_15MIN", 20),
});

/** Product auto-detect runs while the user types (debounced) → higher limit. */
export const detectLimiter = rateLimit({
  name: "product-detection",
  windowMs: minutes(1),
  max: envInt("RATE_LIMIT_DETECT_PER_MIN", 60),
});

/** Knowledge Base uploads (files are stored; indexing is a separate call). Folders arrive in batches. */
export const kbUploadLimiter = rateLimit({
  name: "kb-upload",
  windowMs: minutes(15),
  max: envInt("RATE_LIMIT_KB_UPLOAD_PER_15MIN", 120),
});

/** Knowledge Base questions: each one is an embedding + a streamed LLM answer. */
export const kbChatLimiter = rateLimit({
  name: "kb-chat",
  windowMs: minutes(1),
  max: envInt("RATE_LIMIT_KB_CHAT_PER_MIN", 20),
});

/** Dossier uploads: parsing + embeddings. */
export const uploadLimiter = rateLimit({
  name: "upload",
  windowMs: minutes(15),
  max: envInt("RATE_LIMIT_UPLOAD_PER_15MIN", 30),
});
