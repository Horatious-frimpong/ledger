import { Router } from "express";
import { rateLimit } from "../security.js";
import { buildSummary } from "../summary.js";
import { parse, periodSchema } from "../validation.js";
import { renderStatement, statementFileName } from "../report.js";
import { loadOrganization } from "./organizations.js";

export const reportRouter = Router();

reportRouter.get("/organizations/:orgId/report.pdf", rateLimit("report", 30, 60), async (req, res) => {
  const org = await loadOrganization(req);
  const { from, to } = parse(periodSchema, req.query);
  const summary = await buildSummary(org.id, from, to);
  const pdf = await renderStatement({ id: org.id, name: org.name }, summary, new Date());
  const name = statementFileName(org.name, from, to);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="statement.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader("Content-Length", String(pdf.length));
  res.end(pdf);
});
