import { useEffect, useState } from "react";
import { LIMITS } from "../../shared/constants";
import { isRealDate, periodRange, type PeriodName } from "../../shared/dates";
import { today } from "../lib/format";
import type { Period } from "../lib/period";
import { Field } from "./Field";

const PRESETS: { key: PeriodName; label: string }[] = [
  { key: "month", label: "Month" },
  { key: "quarter", label: "Quarter" },
  { key: "year", label: "Year" },
  { key: "all", label: "All" },
];

export function PeriodPicker({ period, onChange }: { period: Period; onChange: (period: Period) => void }) {
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to);
  useEffect(() => {
    setFrom(period.from);
    setTo(period.to);
  }, [period.from, period.to]);

  const now = today();
  const active = PRESETS.find((p) => {
    const range = periodRange(p.key, now, LIMITS.earliestDate);
    return range.from === period.from && range.to === period.to;
  })?.key;
  const reversed = Boolean(from && to && from > to);

  function edit(nextFrom: string, nextTo: string) {
    setFrom(nextFrom);
    setTo(nextTo);
    if (isRealDate(nextFrom) && isRealDate(nextTo) && nextFrom <= nextTo && nextFrom >= LIMITS.earliestDate) {
      onChange({ from: nextFrom, to: nextTo });
    }
  }

  return (
    <div className="period">
      <div className="segmented" role="group" aria-label="Period">
        {PRESETS.map((preset) => (
          <button key={preset.key} type="button" aria-pressed={active === preset.key} onClick={() => onChange(periodRange(preset.key, now, LIMITS.earliestDate))}>
            {preset.label}
          </button>
        ))}
      </div>
      <Field label="From">
        {(props) => <input {...props} className="input" type="date" value={from} min={LIMITS.earliestDate} onChange={(e) => edit(e.target.value, to)} />}
      </Field>
      <Field label="To" error={reversed ? "Invalid" : undefined}>
        {(props) => <input {...props} className="input" type="date" value={to} min={LIMITS.earliestDate} onChange={(e) => edit(from, e.target.value)} />}
      </Field>
    </div>
  );
}
