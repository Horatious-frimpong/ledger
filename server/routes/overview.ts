import { Router } from "express";
import { query } from "../db.js";
import { rateLimit } from "../security.js";
import { buildSummary, resultOf } from "../summary.js";
import { parse, periodSchema } from "../validation.js";
import { renderStatement, statementFileName } from "../report.js";

export const overviewRouter = Router();

/**
 * The owner's combined view: every organization plus Personal, added together, with one line per
 * space. This is the only place records from different organizations are brought together, and
 * it shows totals only. Each organization's own screens still show nothing but its own records.
 */
overviewRouter.get("/overview", async (req, res) => {
  const { from, to } = parse(periodSchema, req.query);
  const [summary, rows] = await Promise.all([
    buildSummary(null, from, to),
    query<{ id: string; name: string; is_personal: boolean; revenue: number; expenses: number }>(
      `select o.id, o.name, o.is_personal,
              coalesce(sum(e.amount_pesewas) filter (where e.kind = 'revenue'), 0)::bigint as revenue,
              coalesce(sum(e.amount_pesewas) filter (where e.kind = 'expense'), 0)::bigint as expenses
         from organizations o
         left join entries e on e.organization_id = o.id and e.happened_on between $1 and $2
        group by o.id
        order by o.is_personal desc, lower(o.name), o.id`,
      [from, to],
    ),
  ]);
  res.json({
    summary,
    spaces: rows.map((row) => {
      const balance = row.revenue - row.expenses;
      return { id: row.id, name: row.name, personal: row.is_personal, revenue: row.revenue, expenses: row.expenses, balance, result: resultOf(balance) };
    }),
  });
});

overviewRouter.get("/overview/report.pdf", rateLimit("report", 30, 60), async (req, res) => {
  const { from, to } = parse(periodSchema, req.query);
  const summary = await buildSummary(null, from, to);
  const pdf = await renderStatement({ id: "00000000-0000-0000-0000-000000000000", name: "All accounts" }, summary, new Date());
  const name = statementFileName("All accounts", from, to);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="statement.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader("Content-Length", String(pdf.length));
  res.end(pdf);
});
