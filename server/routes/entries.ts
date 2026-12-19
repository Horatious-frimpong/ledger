import { Router, type Request } from "express";
import { AppError, WORDS } from "../errors.js";
import { isForeignKeyViolation, query } from "../db.js";
import { rateLimit } from "../security.js";
import type { Kind } from "../../shared/constants.js";
import { canonicalCategory } from "../categories.js";
import { entryListSchema, entrySchema, parse, uuidSchema } from "../validation.js";
import { loadOrganization } from "./organizations.js";

export const entriesRouter = Router();

const write = rateLimit("write", 120, 60);
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

type EntryRow = {
  id: string;
  kind: "revenue" | "expense";
  amount_pesewas: number;
  category: string;
  note: string;
  description: string;
  happened_on: string;
  created_at: Date;
};

const COLUMNS = "id, kind, amount_pesewas, category, note, description, happened_on, created_at";

const toEntry = (row: EntryRow) => ({
  id: row.id,
  kind: row.kind,
  amount: row.amount_pesewas,
  category: row.category,
  note: row.note,
  description: row.description,
  happenedOn: row.happened_on,
  createdAt: row.created_at,
});

function entryId(req: Request): string {
  const id = uuidSchema.safeParse(req.params.entryId);
  if (!id.success) throw new AppError(404, WORDS.missing);
  return id.data;
}

/** The categories already used in this organization, for suggestions and filters. */
entriesRouter.get("/organizations/:orgId/categories", async (req, res) => {
  const org = await loadOrganization(req);
  const rows = await query<{ kind: Kind; category: string }>(
    "select distinct kind, category from entries where organization_id = $1 order by category",
    [org.id],
  );
  res.json({
    revenue: rows.filter((r) => r.kind === "revenue").map((r) => r.category),
    expense: rows.filter((r) => r.kind === "expense").map((r) => r.category),
  });
});

entriesRouter.get("/organizations/:orgId/entries", async (req, res) => {
  const org = await loadOrganization(req);
  const f = parse(entryListSchema, req.query);
  // Every query below starts from this organization, so no other organization's rows can appear.
  const where: string[] = ["organization_id = $1"];
  const params: unknown[] = [org.id];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    where.push(sql.replace("?", `$${params.length}`));
  };
  if (f.kind) add("kind = ?", f.kind);
  if (f.category) add("category = ?", f.category);
  if (f.from) add("happened_on >= ?", f.from);
  if (f.to) add("happened_on <= ?", f.to);
  if (f.q) {
    params.push(`%${escapeLike(f.q)}%`);
    where.push(`(note ilike $${params.length} or description ilike $${params.length} or category ilike $${params.length})`);
  }
  const clause = `where ${where.join(" and ")}`;
  const [rows, count] = await Promise.all([
    query<EntryRow>(
      `select ${COLUMNS} from entries ${clause}
        order by happened_on desc, created_at desc, id
        limit ${f.limit} offset ${(f.page - 1) * f.limit}`,
      params,
    ),
    query<{ total: number }>(`select count(*)::bigint as total from entries ${clause}`, params),
  ]);
  res.json({ items: rows.map(toEntry), total: count[0]?.total ?? 0, page: f.page, limit: f.limit });
});

entriesRouter.post("/organizations/:orgId/entries", write, async (req, res) => {
  const org = await loadOrganization(req);
  const e = parse(entrySchema, req.body);
  const category = await canonicalCategory(org.id, e.kind, e.category);
  try {
    const rows = await query<EntryRow>(
      `insert into entries (organization_id, kind, amount_pesewas, category, note, description, happened_on)
       values ($1, $2, $3, $4, $5, $6, $7) returning ${COLUMNS}`,
      [org.id, e.kind, e.amount, category, e.note, e.description, e.happenedOn],
    );
    res.status(201).json({ entry: toEntry(rows[0]!) });
  } catch (error) {
    // The organization was deleted a moment ago.
    if (isForeignKeyViolation(error)) throw new AppError(404, WORDS.missing);
    throw error;
  }
});

entriesRouter.get("/organizations/:orgId/entries/:entryId", async (req, res) => {
  const org = await loadOrganization(req);
  const rows = await query<EntryRow>(`select ${COLUMNS} from entries where id = $1 and organization_id = $2`, [entryId(req), org.id]);
  if (!rows[0]) throw new AppError(404, WORDS.missing);
  res.json({ entry: toEntry(rows[0]) });
});

entriesRouter.patch("/organizations/:orgId/entries/:entryId", write, async (req, res) => {
  const org = await loadOrganization(req);
  const id = entryId(req);
  const e = parse(entrySchema, req.body);
  const category = await canonicalCategory(org.id, e.kind, e.category);
  const rows = await query<EntryRow>(
    `update entries
        set kind = $3, amount_pesewas = $4, category = $5, note = $6, description = $7, happened_on = $8, updated_at = now()
      where id = $1 and organization_id = $2
      returning ${COLUMNS}`,
    [id, org.id, e.kind, e.amount, category, e.note, e.description, e.happenedOn],
  );
  if (!rows[0]) throw new AppError(404, WORDS.missing);
  res.json({ entry: toEntry(rows[0]) });
});

entriesRouter.delete("/organizations/:orgId/entries/:entryId", write, async (req, res) => {
  const org = await loadOrganization(req);
  const rows = await query<{ id: string }>("delete from entries where id = $1 and organization_id = $2 returning id", [entryId(req), org.id]);
  if (!rows[0]) throw new AppError(404, WORDS.missing);
  res.json({ ok: true });
});
