import { toDay } from "../../shared/dates";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Format a YYYY-MM-DD string without shifting it across time zones. */
export function formatDate(value: string): string {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number) as [number, number, number];
  return dateFormat.format(new Date(y, m - 1, d));
}

export const today = (): string => toDay(new Date());
