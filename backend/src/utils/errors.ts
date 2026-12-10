export class AppError extends Error {
  readonly statusCode: number;
  readonly expose: boolean;
  /** Extra JSON fields returned next to `error` (only when `expose` is true). */
  readonly details?: Record<string, unknown>;

  constructor(message: string, statusCode = 500, expose = true, details?: Record<string, unknown>) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.expose = expose;
    this.details = details;
  }
}

/** The resource exists but isn't in a state that allows this (e.g. analysis still running). */
export class ConflictError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 409, true, details);
    this.name = "ConflictError";
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message: string, retryAfterSeconds: number) {
    super(message, 429, true, { retryAfterSeconds });
    this.name = "TooManyRequestsError";
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found") {
    super(message, 404);
    this.name = "NotFoundError";
  }
}

export class ValidationError extends AppError {
  constructor(message = "Invalid request") {
    super(message, 400);
    this.name = "ValidationError";
  }
}

export class UpstreamServiceError extends AppError {
  constructor(service: string, message: string) {
    super(`${service} error: ${message}`, 502);
    this.name = "UpstreamServiceError";
  }
}
