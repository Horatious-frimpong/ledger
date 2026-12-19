import type { Result } from "../shared/constants.js";
import { query } from "./db.js";

export type CategoryTotal = { category: string; total: number; count: number };

export type Summary = {
  from: string;
  to: string;
  revenue: number;
  expenses: number;
  /** Revenue minus expenses. Negative means a loss. */
  balance: number;
  result: Result;
  entryCount: number;
  revenueByCategory: CategoryTotal[];
  expensesByCategory: CategoryTotal[];
};

export const resultOf = (balance: number): Result => (balance > 0 ? "profit" : balance < 0 ? "loss" : "even");

/**
 * Add up entries between two dates (both included). Give an organization id to read only that
 * organization's rows. Give null for the owner's combined view of every organization and Personal.
 */
export async function buildSummary(organizationId: string | null, from: string, to: string): Promise<Summary> {
  const rows = await query<{ kind: "revenue" | "expense"; category: string; total: number; count: number }>(
    `select kind, category, sum(amount_pesewas)::bigint as total, count(*)::bigint as count
       from entries
      where ($1::uuid is null or organization_id = $1::uuid) and happened_on between $2 and $3
      group by kind, category
      order by sum(amount_pesewas) desc, category`,
    [organizationId, from, to],
  );
  const revenueByCategory: CategoryTotal[] = [];
  const expensesByCategory: CategoryTotal[] = [];
  for (const row of rows) {
    (row.kind === "revenue" ? revenueByCategory : expensesByCategory).push({
      category: row.category,
      total: row.total,
      count: row.count,
    });
  }
  const sum = (list: CategoryTotal[]) => list.reduce((acc, item) => acc + item.total, 0);
  const revenue = sum(revenueByCategory);
  const expenses = sum(expensesByCategory);
  const balance = revenue - expenses;
  return {
    from,
    to,
    revenue,
    expenses,
    balance,
    result: resultOf(balance),
    entryCount: [...revenueByCategory, ...expensesByCategory].reduce((acc, item) => acc + item.count, 0),
    revenueByCategory,
    expensesByCategory,
  };
}
