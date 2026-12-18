import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { databaseProblem } from "./db.js";
import { AppError, WORDS } from "./errors.js";
import { fromZod } from "./validation.js";

export function notFound(_req: Request, _res: Response, next: NextFunction) {
  next(new AppError(404, WORDS.missing));
}

export function errorHandler(error: unknown, req: Request, res: Response, _next: NextFunction) {
  let status = 500;
  let body: { error: string; fields?: Record<string, string> } = { error: WORDS.failed };

  const e = error as { type?: string };
  if (error instanceof AppError) {
    status = error.status;
    body = { error: error.message, ...(error.fields ? { fields: error.fields } : {}) };
  } else if (error instanceof ZodError) {
    const mapped = fromZod(error);
    status = mapped.status;
    body = { error: mapped.message, fields: mapped.fields };
  } else if (e?.type === "entity.too.large") {
    status = 413;
    body = { error: WORDS.large };
  } else if (e?.type === "entity.parse.failed" || error instanceof SyntaxError) {
    status = 400;
    body = { error: WORDS.check };
  } else if (databaseProblem(error)) {
    // Visitors get one plain word; the real reason goes to the log.
    console.error(`${req.method} ${req.path}: ${databaseProblem(error)} (${(error as Error).message})`);
    status = 503;
    body = { error: WORDS.unavailable };
  } else {
    console.error(`${req.method} ${req.path} failed:`, error instanceof Error ? error.stack : error);
  }
  if (res.headersSent) return res.end();
  res.setHeader("Cache-Control", "no-store");
  res.status(status).json(body);
}
