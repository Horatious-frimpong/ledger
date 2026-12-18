import type { Result } from "../lib/types";
import { ArrowDown, ArrowUp, Equals } from "./Icons";

const WORD: Record<Result, string> = { profit: "Profit", loss: "Loss", even: "Even" };


/** Profit, Loss or Even, with its own arrow so colour is never the only signal. */
export function ResultPill({ result }: { result: Result }) {
  return (
    <span className={`result result--${result}`}>
      {result === "profit" ? <ArrowUp /> : result === "loss" ? <ArrowDown /> : <Equals />}
      {WORD[result]}
    </span>
  );
}
