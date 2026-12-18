import type { NextFunction, Request, Response } from "express";
import { AppError, WORDS } from "./errors.js";
import { query } from "./db.js";

export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Cache-Control", "no-store");
  next();
}

/**
 * Browsers always send an Origin header on cross-site writes. Reject any write whose Origin is
 * not this site, so another website can't make your browser change your records.
 */
export function sameOriginWrites(req: Request, _res: Response, next: NextFunction) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  if (!origin) return next();
  const host = (req.get("x-forwarded-host") ?? req.get("host") ?? "").split(",")[0]?.trim();
  try {
    if (new URL(origin).host === host) return next();
  } catch {
    // fall through to the rejection below
  }
  next(new AppError(403, WORDS.blocked));
}

export function clientIp(req: Request): string {
  // Vercel sets x-forwarded-for to the real client address, so the first entry is trustworthy there.
  const forwarded = req.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.socket.remoteAddress || "unknown";
}

/**
 * Count one hit against `key` in a fixed window stored in Postgres, so the limit holds across
 * server instances. Returns whether the caller is still within the limit.
 */
export async function consumeRateLimit(key: string, limit: number, windowSeconds: number): Promise<{ allowed: boolean; retryAfter: number }> {
  const rows = await query<{ hits: number; wait: number }>(
    `insert into rate_limits (key, hits, reset_at)
     values ($1, 1, now() + make_interval(secs => $2))
     on conflict (key) do update set
       hits = case when rate_limits.reset_at <= now() then 1 else rate_limits.hits + 1 end,
       reset_at = case when rate_limits.reset_at <= now()
                       then now() + make_interval(secs => $2) else rate_limits.reset_at end
     returning hits, ceil(extract(epoch from (reset_at - now())))::int as wait`,
    [key, windowSeconds],
  );
  const row = rows[0];
  if (Math.random() < 0.02) {
    void query("delete from rate_limits where reset_at < now() - interval '1 hour'").catch(() => undefined);
  }
  return { allowed: !row || row.hits <= limit, retryAfter: Math.max(1, row?.wait ?? 1) };
}

export function rateLimit(scope: string, limit: number, windowSeconds: number) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { allowed, retryAfter } = await consumeRateLimit(`${scope}:ip:${clientIp(req)}`, limit, windowSeconds);
      if (!allowed) {
        res.setHeader("Retry-After", String(retryAfter));
        return next(new AppError(429, WORDS.wait));
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}
