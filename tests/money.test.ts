import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isRealDate, periodRange } from "../shared/dates.js";
import { formatCedis, parseAmount, toInputValue } from "../shared/money.js";

describe("amounts", () => {
  it("reads what people type into whole pesewas", () => {
    assert.equal(parseAmount("1,234.50"), 123450);
    assert.equal(parseAmount("80"), 8000);
    assert.equal(parseAmount("0.5"), 50);
    assert.equal(parseAmount("0.05"), 5);
    assert.equal(parseAmount(" 5 "), 500);
    assert.equal(parseAmount("999,999,999.99"), 99_999_999_999);
  });

  it("refuses anything that could be misread", () => {
    for (const bad of ["12,50", "1,23", "0", "0.00", "-5", "1e3", "", " ", "1.234", ".5", "1,00", "abc", "1,234,56", "1,000,000,000", "5 0"]) {
      assert.equal(parseAmount(bad), null, `"${bad}" should be refused`);
    }
  });

  it("adds exactly, with no decimal drift", () => {
    assert.equal(parseAmount("0.1")! + parseAmount("0.2")!, parseAmount("0.3"));
  });

  it("shows cedis the same way everywhere", () => {
    assert.equal(formatCedis(123456), "GH₵\u00a01,234.56");
    assert.equal(formatCedis(5), "GH₵\u00a00.05");
    assert.equal(formatCedis(0), "GH₵\u00a00.00");
    assert.equal(formatCedis(-123450), "−GH₵\u00a01,234.50");
    assert.equal(formatCedis(100_000_000), "GH₵\u00a01,000,000.00");
    assert.equal(toInputValue(123450), "1234.50");
    assert.equal(toInputValue(5), "0.05");
  });
});

describe("dates", () => {
  it("knows real days from impossible ones", () => {
    assert.equal(isRealDate("2024-02-29"), true);
    assert.equal(isRealDate("2026-02-29"), false);
    assert.equal(isRealDate("2026-13-01"), false);
    assert.equal(isRealDate("2026-1-1"), false);
    assert.equal(isRealDate("tomorrow"), false);
  });

  it("works out named periods", () => {
    assert.deepEqual(periodRange("month", "2024-02-15", "2000-01-01"), { from: "2024-02-01", to: "2024-02-29" });
    assert.deepEqual(periodRange("quarter", "2026-11-05", "2000-01-01"), { from: "2026-10-01", to: "2026-12-31" });
    assert.deepEqual(periodRange("quarter", "2026-01-31", "2000-01-01"), { from: "2026-01-01", to: "2026-03-31" });
    assert.deepEqual(periodRange("year", "2026-06-01", "2000-01-01"), { from: "2026-01-01", to: "2026-12-31" });
    assert.deepEqual(periodRange("all", "2026-06-01", "2000-01-01"), { from: "2000-01-01", to: "2026-06-01" });
  });
});
