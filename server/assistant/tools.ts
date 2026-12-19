import { z } from "zod";
import { KINDS, LIMITS, type Kind } from "../../shared/constants.js";
import { isRealDate } from "../../shared/dates.js";
import { toInputValue } from "../../shared/money.js";
import { canonicalCategory } from "../categories.js";
import { query } from "../db.js";
import { buildSummary, type CategoryTotal } from "../summary.js";
import { entrySchema, periodSchema, uuidSchema } from "../validation.js";
import type { ToolSpec } from "./model.js";

/** A change the assistant suggests. It is only ever shown to the owner; nothing is saved until they confirm. */
export type ProposedFields = { kind: Kind; amount: string; happenedOn: string; category: string; note: string; description: string };
export type Proposal = { id: string; action: "add" | "edit"; entryId?: string; entry: ProposedFields; before?: ProposedFields };

export const MAX_PROPOSALS = 10;

export type ToolContext = { organizationId: string; proposals: Proposal[] };
export type ToolResult = { text: string; isError?: boolean };

const day = { type: "string", description: "A date as YYYY-MM-DD" };
const entryProperties = {
  kind: { type: "string", enum: [...KINDS], description: "revenue for money received, expense for money spent" },
  amount: { type: "string", description: "Positive amount in cedis with at most 2 decimals, for example 1234.50. No currency symbol." },
  date: { ...day, description: "The day it happened, YYYY-MM-DD. Not in the future." },
  category: { type: "string", description: "A short category such as Sales, Rent or Fuel. Prefer one this organization already uses." },
  note: { type: "string", description: "Optional short label, at most 200 characters" },
  description: { type: "string", description: "Optional longer details, at most 1000 characters" },
};

export const TOOLS: ToolSpec[] = [
  {
    name: "get_summary",
    description: "Total revenue, total expenses, balance and profit or loss for a period, with totals per category. Dates are included at both ends.",
    input_schema: { type: "object", properties: { from: day, to: day }, required: ["from", "to"] },
  },
  {
    name: "monthly_totals",
    description: "Revenue, expenses and balance for each month in a period. Months with no entries are listed with zeros. Use it to see trends or missing months.",
    input_schema: { type: "object", properties: { from: day, to: day }, required: ["from", "to"] },
  },
  {
    name: "list_entries",
    description: "List individual entries (with their ids), newest first unless sorted otherwise. Use filters to narrow down. At most 50 per call.",
    input_schema: {
      type: "object",
      properties: {
        from: day,
        to: day,
        kind: { type: "string", enum: [...KINDS] },
        category: { type: "string", description: "Exact category name" },
        search: { type: "string", description: "Text to look for in the note, description or category" },
        sort: { type: "string", enum: ["newest", "oldest", "largest", "smallest"] },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
    },
  },
  {
    name: "propose_add_entry",
    description: "Prepare a NEW entry for the owner to confirm. Nothing is saved until the owner presses Confirm.",
    input_schema: { type: "object", properties: entryProperties, required: ["kind", "amount", "date", "category"] },
  },
  {
    name: "propose_edit_entry",
    description:
      "Prepare a change to an EXISTING entry for the owner to confirm. Give every field (keep the ones that stay the same). Find the entry_id with list_entries first. Nothing is saved until the owner presses Confirm.",
    input_schema: { type: "object", properties: { entry_id: { type: "string", description: "The entry's id from list_entries" }, ...entryProperties }, required: ["entry_id", "kind", "amount", "date", "category"] },
  },
];

/** Cedis as a plain signed string, e.g. "-499.50". The model never sees pesewas. */
const cedis = (pesewas: number) => `${pesewas < 0 ? "-" : ""}${toInputValue(pesewas)}`;
const json = (value: unknown): ToolResult => ({ text: JSON.stringify(value) });
const fail = (text: string): ToolResult => ({ text, isError: true });

const optionalDay = z.string().refine(isRealDate, "must be a real date written YYYY-MM-DD").optional();

const listSchema = z.object({
  from: optionalDay,
  to: optionalDay,
  kind: z.enum(KINDS).optional(),
  category: z.string().trim().max(LIMITS.categoryMax).optional(),
  search: z.string().trim().max(LIMITS.searchMax).optional(),
  sort: z.enum(["newest", "oldest", "largest", "smallest"]).default("newest"),
  limit: z.number().int().min(1).max(50).default(25),
});

const ORDER = {
  newest: "happened_on desc, created_at desc",
  oldest: "happened_on asc, created_at asc",
  largest: "amount_pesewas desc, happened_on desc",
  smallest: "amount_pesewas asc, happened_on desc",
} as const;

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

function describeProblems(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ");
}

const FIELD_HINTS =
  "Amount must be a positive number like 1234.50 (max 2 decimals, no symbols). Date must be a real day (YYYY-MM-DD), today or earlier. Category is required (max 40 characters). Note max 200 characters, description max 1000.";

function proposalFields(input: Record<string, unknown>) {
  return entrySchema.safeParse({
    kind: input.kind,
    amount: typeof input.amount === "number" ? String(input.amount) : input.amount,
    happenedOn: input.date,
    category: input.category,
    note: input.note,
    description: input.description,
  });
}

/** Run one tool for one organization. The organization comes from the address the owner is on, never from the model. */
export async function runTool(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolResult> {
  const input = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const org = ctx.organizationId;

  switch (name) {
    case "get_summary": {
      const period = periodSchema.safeParse({ from: input.from, to: input.to });
      if (!period.success) return fail(`Bad period. ${describeProblems(period.error)}. Use real dates (YYYY-MM-DD) with from on or before to.`);
      const s = await buildSummary(org, period.data.from, period.data.to);
      const lines = (rows: CategoryTotal[]) => rows.map((r) => ({ category: r.category, total: cedis(r.total), entries: r.count }));
      return json({
        from: s.from,
        to: s.to,
        revenue: cedis(s.revenue),
        expenses: cedis(s.expenses),
        balance: cedis(s.balance),
        result: s.result,
        entries: s.entryCount,
        revenueByCategory: lines(s.revenueByCategory),
        expensesByCategory: lines(s.expensesByCategory),
      });
    }

    case "monthly_totals": {
      const period = periodSchema.safeParse({ from: input.from, to: input.to });
      if (!period.success) return fail(`Bad period. ${describeProblems(period.error)}.`);
      const { from, to } = period.data;
      const rows = await query<{ month: string; kind: Kind; total: number }>(
        `select to_char(happened_on, 'YYYY-MM') as month, kind, sum(amount_pesewas)::bigint as total
           from entries where organization_id = $1 and happened_on between $2 and $3
          group by 1, 2 order by 1`,
        [org, from, to],
      );
      const byMonth = new Map<string, { revenue: number; expenses: number }>();
      // List every month in the period, so months with no entries show as zeros.
      let y = Number(from.slice(0, 4));
      let m = Number(from.slice(5, 7));
      while (byMonth.size < 240) {
        const key = `${y}-${String(m).padStart(2, "0")}`;
        if (key > to.slice(0, 7)) break;
        byMonth.set(key, { revenue: 0, expenses: 0 });
        if (m === 12) {
          m = 1;
          y++;
        } else {
          m++;
        }
      }
      for (const row of rows) {
        const slot = byMonth.get(row.month) ?? { revenue: 0, expenses: 0 };
        if (row.kind === "revenue") slot.revenue = row.total;
        else slot.expenses = row.total;
        byMonth.set(row.month, slot);
      }
      return json({
        from,
        to,
        months: [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, v]) => ({ month, revenue: cedis(v.revenue), expenses: cedis(v.expenses), balance: cedis(v.revenue - v.expenses) })),
      });
    }

    case "list_entries": {
      const parsed = listSchema.safeParse(input);
      if (!parsed.success) return fail(`Bad filter. ${describeProblems(parsed.error)}`);
      const f = parsed.data;
      const where = ["organization_id = $1"];
      const params: unknown[] = [org];
      const add = (sql: string, value: unknown) => {
        params.push(value);
        where.push(sql.replace("?", `$${params.length}`));
      };
      if (f.from) add("happened_on >= ?", f.from);
      if (f.to) add("happened_on <= ?", f.to);
      if (f.kind) add("kind = ?", f.kind);
      if (f.category) add("lower(category) = lower(?)", f.category);
      if (f.search) {
        params.push(`%${escapeLike(f.search)}%`);
        where.push(`(note ilike $${params.length} or description ilike $${params.length} or category ilike $${params.length})`);
      }
      const clause = `where ${where.join(" and ")}`;
      const [rows, count] = await Promise.all([
        query<{ id: string; kind: Kind; amount_pesewas: number; category: string; note: string; description: string; happened_on: string }>(
          `select id, kind, amount_pesewas, category, note, description, happened_on from entries ${clause} order by ${ORDER[f.sort]}, id limit ${f.limit}`,
          params,
        ),
        query<{ total: number }>(`select count(*)::bigint as total from entries ${clause}`, params),
      ]);
      return json({
        totalMatching: count[0]?.total ?? 0,
        shown: rows.length,
        entries: rows.map((r) => ({
          id: r.id,
          date: r.happened_on,
          kind: r.kind,
          amount: cedis(r.amount_pesewas),
          category: r.category,
          note: r.note,
          description: r.description.length > 300 ? `${r.description.slice(0, 300)}…` : r.description,
        })),
      });
    }

    case "propose_add_entry":
    case "propose_edit_entry": {
      if (ctx.proposals.length >= MAX_PROPOSALS) return fail("Too many proposals in one answer. Ask the owner to confirm these first.");
      const editing = name === "propose_edit_entry";

      let entryId: string | undefined;
      let before: ProposedFields | undefined;
      if (editing) {
        const id = uuidSchema.safeParse(input.entry_id);
        if (!id.success) return fail("entry_id is not valid. Use an id returned by list_entries.");
        const rows = await query<{ kind: Kind; amount_pesewas: number; category: string; note: string; description: string; happened_on: string }>(
          "select kind, amount_pesewas, category, note, description, happened_on from entries where id = $1 and organization_id = $2",
          [id.data, org], // an entry of another organization is simply not found
        );
        const row = rows[0];
        if (!row) return fail("No entry with that id exists in this organization.");
        entryId = id.data;
        before = { kind: row.kind, amount: toInputValue(row.amount_pesewas), happenedOn: row.happened_on, category: row.category, note: row.note, description: row.description };
      }

      const parsed = proposalFields(input);
      if (!parsed.success) return fail(`Rejected, nothing prepared. ${describeProblems(parsed.error)}. ${FIELD_HINTS}`);
      const e = parsed.data;
      const category = await canonicalCategory(org, e.kind, e.category);
      const proposal: Proposal = {
        id: `p${ctx.proposals.length + 1}`,
        action: editing ? "edit" : "add",
        ...(entryId ? { entryId } : {}),
        entry: { kind: e.kind, amount: toInputValue(e.amount), happenedOn: e.happenedOn, category, note: e.note, description: e.description },
        ...(before ? { before } : {}),
      };
      ctx.proposals.push(proposal);
      return { text: `Prepared as ${proposal.id}. It is NOT saved. The owner will see it with Confirm and Skip buttons. Do not say it was saved.` };
    }

    default:
      return fail(`Unknown tool ${name}.`);
  }
}
