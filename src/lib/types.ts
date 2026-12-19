import type { Kind, Result } from "../../shared/constants";

export type { Kind, Result };

export type Organization = { id: string; name: string; createdAt: string; /** The built-in space for records that belong to no organization. */ personal: boolean };
export type OrganizationRow = Organization & { revenue: number; expenses: number; balance: number; result: Result };

export type Entry = {
  id: string;
  kind: Kind;
  /** Whole pesewas (100 pesewas = GH₵ 1). */
  amount: number;
  category: string;
  note: string;
  description: string;
  happenedOn: string;
  createdAt: string;
};

/** Categories already used in one organization. */
export type UsedCategories = { revenue: string[]; expense: string[] };

/** A change the assistant suggests. Nothing is saved until the owner confirms it. */
export type ProposedFields = { kind: Kind; amount: string; happenedOn: string; category: string; note: string; description: string };
export type Proposal = { id: string; action: "add" | "edit"; entryId?: string; entry: ProposedFields; before?: ProposedFields };

/** One line of the combined view: an organization, or Personal. */
export type Space = { id: string; name: string; personal: boolean; revenue: number; expenses: number; balance: number; result: Result };

export type Paged<T> = { items: T[]; total: number; page: number; limit: number };

export type CategoryTotal = { category: string; total: number; count: number };

export type Summary = {
  from: string;
  to: string;
  revenue: number;
  expenses: number;
  balance: number;
  result: Result;
  entryCount: number;
  revenueByCategory: CategoryTotal[];
  expensesByCategory: CategoryTotal[];
};
