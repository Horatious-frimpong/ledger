import { CATEGORIES, type Kind } from "../shared/constants.js";
import { query } from "./db.js";

/**
 * Keep spelling consistent: if someone types "rent" or "fuel" and that category already exists
 * (a quick pick, or one used earlier in this organization), reuse the existing spelling so the
 * totals don't split into "Fuel" and "fuel".
 */
export async function canonicalCategory(organizationId: string, kind: Kind, typed: string): Promise<string> {
  const lower = typed.toLowerCase();
  const preset = CATEGORIES[kind].find((name) => name.toLowerCase() === lower);
  if (preset) return preset;
  const rows = await query<{ category: string }>(
    "select category from entries where organization_id = $1 and kind = $2 and lower(category) = lower($3) order by created_at limit 1",
    [organizationId, kind, typed],
  );
  return rows[0]?.category ?? typed;
}
