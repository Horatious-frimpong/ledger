import { Router } from "express";
import { query } from "../db.js";

export const healthRouter = Router();

healthRouter.get("/health", async (_req, res) => {
  await query("select 1");
  res.json({ ok: true });
});
