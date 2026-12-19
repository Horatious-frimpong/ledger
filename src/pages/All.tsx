import { useState } from "react";
import { Link } from "react-router-dom";
import { formatCedis } from "../../shared/money";
import { Crumbs } from "../components/Crumbs";
import { PeriodPicker } from "../components/PeriodPicker";
import { ResultPill } from "../components/Result";
import { ErrorState, Loading } from "../components/States";
import { api, downloadStatement, qs, toApiError } from "../lib/api";
import { usePeriod } from "../lib/period";
import { useToast } from "../lib/toast";
import type { Space, Summary } from "../lib/types";
import { useAsync } from "../lib/useAsync";
import { usePageTitle } from "../lib/usePageTitle";

export type Overview = { summary: Summary; spaces: Space[] };

export default function All() {
  usePageTitle("All");
  const notify = useToast();
  const [period, setPeriod] = usePeriod();
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useAsync((signal) => api<Overview>(`/overview?${qs(period)}`, { signal }), [period.from, period.to]);
  const s = data?.summary;

  async function download() {
    setBusy(true);
    try {
      await downloadStatement(null, period.from, period.to);
    } catch (failure) {
      notify(toApiError(failure).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container page">
      <Crumbs items={[{ label: "Organizations", to: "/" }, { label: "All" }]} />
      <div className="page__head">
        <h1>All</h1>
        <button type="button" className="btn btn--primary" onClick={download} disabled={busy || !s}>
          {busy && <span className="spinner" aria-hidden="true" />} Download
        </button>
      </div>

      <PeriodPicker period={period} onChange={setPeriod} />

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data || !s ? (
        <Loading />
      ) : (
        <>
          <section className="totals" aria-label="Totals" aria-busy={loading}>
            <div className="total total--revenue">
              <span className="total__label">Revenue</span>
              <strong className="total__figure num">{formatCedis(s.revenue)}</strong>
            </div>
            <div className="total">
              <span className="total__label">Expenses</span>
              <strong className="total__figure num">{formatCedis(s.expenses)}</strong>
            </div>
            <div className="total total--balance">
              <span className="total__label">Balance</span>
              <div className="total__result">
                <strong key={`${s.balance}`} className={`total__figure num closing closing--${s.result}`}>{formatCedis(s.balance)}</strong>
                <ResultPill result={s.result} />
              </div>
            </div>
          </section>

          <ul className="ledger-list" aria-busy={loading}>
            {data.spaces.map((space) => (
              <li key={space.id}>
                <Link to={{ pathname: `/o/${space.id}`, search: qs(period) }} className="ledger-row">
                  <span className="ledger-row__name">{space.name}</span>
                  <span className="ledger-row__figures num">
                    <span>Revenue {formatCedis(space.revenue)}</span>
                    <span>Expenses {formatCedis(space.expenses)}</span>
                  </span>
                  <span className="ledger-row__balance">
                    <span className="balance-figure num">{formatCedis(space.balance)}</span>
                    <ResultPill result={space.result} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
