export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Simulated network latency (ms) — set LATENCY_MS in env, or ?delay= per request (max 3000). */
export function sleep(req) {
  const fromEnv = Number(process.env.LATENCY_MS || 0);
  const fromQuery = Number(req.query.delay || 0);
  const ms = Math.min(3000, Math.max(0, fromQuery || fromEnv));
  return ms ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
}

/** Wrap async route handlers so thrown errors reach the error middleware. */
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
