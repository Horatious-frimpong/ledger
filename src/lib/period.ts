import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { LIMITS } from "../../shared/constants";
import { isRealDate, periodRange } from "../../shared/dates";
import { today } from "./format";

export type Period = { from: string; to: string };

/** The chosen period lives in the address, so a refresh or the back button keeps it. Default: this year. */
export function usePeriod(): [Period, (period: Period) => void] {
  const [params, setParams] = useSearchParams();
  const from = params.get("from");
  const to = params.get("to");
  const valid = from && to && isRealDate(from) && isRealDate(to) && from <= to && from >= LIMITS.earliestDate;
  const period: Period = valid ? { from, to } : periodRange("year", today(), LIMITS.earliestDate);

  const setPeriod = useCallback(
    (next: Period) => {
      setParams(
        (previous) => {
          const updated = new URLSearchParams(previous);
          updated.set("from", next.from);
          updated.set("to", next.to);
          updated.delete("page");
          return updated;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return [period, setPeriod];
}
