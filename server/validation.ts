import { z, ZodError, type ZodTypeAny } from "zod";
import { KINDS, LIMITS } from "../shared/constants.js";
import { isRealDate, utcDay } from "../shared/dates.js";
import { parseAmount } from "../shared/money.js";
import { AppError, WORDS } from "./errors.js";

/** Parse input with a schema; on failure throw a 400 with one short word per field. */
export function parse<S extends ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw fromZod(result.error);
}

export function fromZod(error: ZodError): AppError {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    if (!(key in fields)) fields[key] = issue.message;
  }
  return new AppError(400, WORDS.check, fields);
}

export const uuidSchema = z.string().uuid();

export const nameSchema = z
  .string({ error: "Required" })
  .transform((value) => value.trim().replace(/\s+/g, " "))
  .pipe(z.string().min(1, "Required").min(LIMITS.nameMin, "Short").max(LIMITS.nameMax, "Long"));

export const organizationSchema = z.object({ name: nameSchema });

const todayPlusOne = () => utcDay(new Date(Date.now() + 24 * 60 * 60 * 1000));

export const dateSchema = z
  .string({ error: "Required" })
  .trim()
  .min(1, "Required")
  .refine(isRealDate, "Invalid")
  .refine((value) => value >= LIMITS.earliestDate, "Early")
  .refine((value) => value <= todayPlusOne(), "Future");

const amountSchema = z.string({ error: "Required" }).transform((value, ctx) => {
  const text = value.trim();
  if (!text) {
    ctx.addIssue({ code: "custom", message: "Required" });
    return z.NEVER;
  }
  const pesewas = parseAmount(text);
  if (pesewas === null) {
    const wholeDigits = text.split(".")[0]?.replace(/,/g, "") ?? "";
    const tooBig = /^\d[\d,]*(\.\d{1,2})?$/.test(text) && wholeDigits.length >= 10;
    ctx.addIssue({ code: "custom", message: tooBig ? "Large" : "Invalid" });
    return z.NEVER;
  }
  return pesewas;
});

export const entrySchema = z
  .object({
    kind: z.enum(KINDS, { error: "Invalid" }),
    amount: amountSchema,
    happenedOn: dateSchema,
    category: z
      .string({ error: "Required" })
      .transform((value) => value.trim().replace(/\s+/g, " "))
      .pipe(z.string().min(1, "Required").max(LIMITS.categoryMax, "Long")),
    note: z
      .string()
      .trim()
      .max(LIMITS.noteMax, "Long")
      .nullish()
      .transform((value) => value ?? ""),
    description: z
      .string()
      .trim()
      .max(LIMITS.descriptionMax, "Long")
      .nullish()
      .transform((value) => value ?? ""),
  });

const optionalDay = z
  .string()
  .trim()
  .refine(isRealDate, "Invalid")
  .optional();

export const periodSchema = z
  .object({ from: optionalDay, to: optionalDay })
  .transform((value) => {
    const year = utcDay(new Date()).slice(0, 4);
    return { from: value.from ?? `${year}-01-01`, to: value.to ?? `${year}-12-31` };
  })
  .refine((value) => value.from <= value.to, { path: ["to"], message: "Invalid" });

const trimmedQuery = z
  .string()
  .trim()
  .max(LIMITS.searchMax)
  .optional()
  .transform((value) => value || undefined);

const pageFields = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(LIMITS.pageSizeMax).default(LIMITS.pageSize),
};

export const organizationListSchema = z.object({ q: trimmedQuery, ...pageFields });

export const entryListSchema = z.object({
  kind: z.enum(KINDS).optional(),
  category: z.string().trim().max(40).optional(),
  from: optionalDay,
  to: optionalDay,
  q: trimmedQuery,
  ...pageFields,
});
