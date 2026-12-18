/**
 * Money is always kept as a whole number of pesewas (100 pesewas = GH₵ 1), so adding up
 * never picks up the tiny errors that decimal numbers can have.
 */
import { LIMITS } from "./constants.js";

const NBSP = "\u00a0";

export function groupThousands(whole: number): string {
  return String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** 123456 -> "1,234.56" */
export function formatNumber(pesewas: number): string {
  const abs = Math.abs(Math.trunc(pesewas));
  return `${groupThousands(Math.floor(abs / 100))}.${String(abs % 100).padStart(2, "0")}`;
}

/** 123456 -> "GH₵ 1,234.56" (a minus sign is shown for negative numbers) */
export function formatCedis(pesewas: number): string {
  return `${pesewas < 0 ? "−" : ""}GH₵${NBSP}${formatNumber(pesewas)}`;
}

const AMOUNT_PATTERN = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/;

/**
 * Turn what someone typed ("1,234.50", "80", "0.5") into pesewas. Commas are only accepted as
 * thousands separators, so "12,50" is refused instead of silently becoming 1,250.
 * Returns null when the text is not a usable amount.
 */
export function parseAmount(text: string): number | null {
  const value = text.trim();
  if (!AMOUNT_PATTERN.test(value)) return null;
  const [whole = "0", fraction = ""] = value.replace(/,/g, "").split(".");
  const pesewas = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(pesewas) || pesewas <= 0 || pesewas > LIMITS.amountMaxPesewas) return null;
  return pesewas;
}

/** 123450 -> "1234.50", for filling an edit form. */
export function toInputValue(pesewas: number): string {
  const abs = Math.abs(pesewas);
  return `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}
