import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { config } from "../config.js";
import { AppError } from "../utils/errors.js";
import { rateLimit } from "./rateLimit.js";

/**
 * POC sign-in (demo/test only - NOT real authentication).
 * Any user name + one shared demo password (POC_PASSWORD, default "1234").
 * Real deployments need SSO and role-based access.
 */

/** Brute-force guard for the sign-in endpoint: 30 attempts / 15 min per IP. */
export const loginLimiter = rateLimit({
  name: "sign-in",
  windowMs: 15 * 60_000,
  max: 30,
});

/** Strips odd characters and returns a clean display name, or null when it is too short. */
export function cleanUserName(raw: unknown): string | null {
  const name = String(raw ?? "")
    .replace(/[^\p{L}\p{N} ._-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return name.length >= 2 ? name : null;
}

/** Constant-time string compare (hashes first so the lengths always match). */
function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** POST /api/auth/login  { username, password }  ->  { id, fullName, email } */
export function pocLogin(req: Request, res: Response, next: NextFunction): void {
  try {
    const name = cleanUserName(req.body?.username);
    if (!name) throw new AppError("Enter a user name (at least 2 characters).", 401);

    if (!safeEqual(String(req.body?.password ?? ""), config.poc.password)) {
      throw new AppError("Wrong password.", 401);
    }

    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "") || "user";
    const id = crypto.createHash("sha1").update(`gov-poc:${name.toLowerCase()}`).digest("hex").slice(0, 32);
    res.json({ id, fullName: name, email: `${slug}@poc.local` });
  } catch (err) {
    next(err);
  }
}