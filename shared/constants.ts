/** Limits, names and categories shared by the site and the server. */
export const APP_NAME = "Ledger";

/** The built-in space for records that belong to no organization. */
export const SPACE_NAME = "General";

export const LIMITS = {
  nameMin: 2,
  nameMax: 80,
  noteMax: 200,
  descriptionMax: 1000,
  categoryMax: 40,
  searchMax: 80,
  /** Largest single amount: GH₵ 999,999,999.99, stored in pesewas. */
  amountMaxPesewas: 99_999_999_999,
  earliestDate: "2000-01-01",
  pageSize: 15,
  pageSizeMax: 50,
} as const;

export const KINDS = ["revenue", "expense"] as const;
export type Kind = (typeof KINDS)[number];

/** Quick picks, one word each. Anyone can also type their own category. */
export const CATEGORIES: Record<Kind, readonly string[]> = {
  revenue: ["Sales", "Services", "Donations", "Grants", "Fees", "Interest", "Other"],
  expense: ["Rent", "Salaries", "Supplies", "Utilities", "Transport", "Marketing", "Equipment", "Taxes", "Other"],
};

export const ALL_CATEGORIES: readonly string[] = [...new Set([...CATEGORIES.revenue, ...CATEGORIES.expense])];

export type Result = "profit" | "loss" | "even";
