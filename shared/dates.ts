/** Dates are plain "YYYY-MM-DD" text, never shifted between time zones. */
export const pad = (n: number) => String(n).padStart(2, "0");

export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function toDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export type PeriodName = "month" | "quarter" | "year" | "all";

/** The first and last day of a named period containing `today` (a YYYY-MM-DD string). */
export function periodRange(name: PeriodName, today: string, earliest: string): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
  switch (name) {
    case "month":
      return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDay(y, m))}` };
    case "quarter": {
      const first = Math.floor((m - 1) / 3) * 3 + 1;
      const last = first + 2;
      return { from: `${y}-${pad(first)}-01`, to: `${y}-${pad(last)}-${pad(lastDay(y, last))}` };
    }
    case "year":
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    case "all":
      return { from: earliest, to: today };
  }
}
