import { Router, type Request } from "express";
import { SPACE_NAME } from "../../shared/constants.js";
import { AppError, WORDS } from "../errors.js";
import { isUniqueViolation, query } from "../db.js";
import { rateLimit } from "../security.js";
import { resultOf } from "../summary.js";
import { buildSummary } from "../summary.js";
import { organizationListSchema, organizationSchema, parse, periodSchema, uuidSchema } from "../validation.js";

export const organizationsRouter = Router();

const write = rateLimit("write", 120, 60);
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

type OrganizationRow = { id: string; name: string; created_at: Date; is_personal: boolean };

/** The built-in space's name is taken, so no organization can use it. */
const isReserved = (name: string) => name.toLowerCase() === SPACE_NAME.toLowerCase();

/** The organization named in the address, or a "missing" error. */
export async function loadOrganization(req: Request): Promise<OrganizationRow> {
  const id = uuidSchema.safeParse(req.params.orgId);
  if (!id.success) throw new AppError(404, WORDS.missing);
  const rows = await query<OrganizationRow>("select id, name, created_at, is_personal from organizations where id = $1", [id.data]);
  const row = rows[0];
  if (!row) throw new AppError(404, WORDS.missing);
  return row;
}

export const toOrganization = (row: OrganizationRow) => ({ id: row.id, name: row.name, createdAt: row.created_at, personal: row.is_personal });

organizationsRouter.get("/organizations", async (req, res) => {
  const f = parse(organizationListSchema, req.query);
  const params: unknown[] = [];
  // The built-in space is not an organization, so it is not part of this list (it has its own place on the home screen).
  let where = "where not o.is_personal";
  if (f.q) {
    params.push(`%${escapeLike(f.q)}%`);
    where += " and o.name ilike $1";
  }
  const [rows, count] = await Promise.all([
    query<OrganizationRow & { revenue: number; expenses: number }>(
      `select o.id, o.name, o.created_at, o.is_personal,
              coalesce(sum(e.amount_pesewas) filter (where e.kind = 'revenue'), 0)::bigint as revenue,
              coalesce(sum(e.amount_pesewas) filter (where e.kind = 'expense'), 0)::bigint as expenses
         from organizations o left join entries e on e.organization_id = o.id
         ${where}
        group by o.id
        order by lower(o.name), o.id
        limit ${f.limit} offset ${(f.page - 1) * f.limit}`,
      params,
    ),
    query<{ total: number }>(`select count(*)::bigint as total from organizations o ${where}`, params),
  ]);
  res.json({
    items: rows.map((row) => {
      const balance = row.revenue - row.expenses;
      return { ...toOrganization(row), revenue: row.revenue, expenses: row.expenses, balance, result: resultOf(balance) };
    }),
    total: count[0]?.total ?? 0,
    page: f.page,
    limit: f.limit,
  });
});

organizationsRouter.post("/organizations", write, async (req, res) => {
  const { name } = parse(organizationSchema, req.body);
  if (isReserved(name)) throw new AppError(409, WORDS.exists, { name: WORDS.exists });
  try {
    const rows = await query<OrganizationRow>("insert into organizations (name) values ($1) returning id, name, created_at, is_personal", [name]);
    res.status(201).json({ organization: toOrganization(rows[0]!) });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError(409, WORDS.exists, { name: WORDS.exists });
    throw error;
  }
});

organizationsRouter.get("/organizations/:orgId", async (req, res) => {
  res.json({ organization: toOrganization(await loadOrganization(req)) });
});

organizationsRouter.patch("/organizations/:orgId", write, async (req, res) => {
  const org = await loadOrganization(req);
  if (org.is_personal) throw new AppError(403, WORDS.blocked);
  const { name } = parse(organizationSchema, req.body);
  if (isReserved(name)) throw new AppError(409, WORDS.exists, { name: WORDS.exists });
  try {
    const rows = await query<OrganizationRow>("update organizations set name = $2 where id = $1 returning id, name, created_at, is_personal", [org.id, name]);
    if (!rows[0]) throw new AppError(404, WORDS.missing);
    res.json({ organization: toOrganization(rows[0]) });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError(409, WORDS.exists, { name: WORDS.exists });
    throw error;
  }
});

organizationsRouter.delete("/organizations/:orgId", write, async (req, res) => {
  const org = await loadOrganization(req);
  if (org.is_personal) throw new AppError(403, WORDS.blocked);
  await query("delete from organizations where id = $1", [org.id]); // its entries go with it
  res.json({ ok: true });
});

organizationsRouter.get("/organizations/:orgId/summary", async (req, res) => {
  const org = await loadOrganization(req);
  const { from, to } = parse(periodSchema, req.query);
  res.json({ summary: await buildSummary(org.id, from, to) });
});
