import { useState } from "react";
import { useParams } from "react-router-dom";
import { formatCedis } from "../../shared/money";
import { Crumbs } from "../components/Crumbs";
import { PeriodPicker } from "../components/PeriodPicker";
import { ResultPill } from "../components/Result";
import { ErrorState, Loading } from "../components/States";
import { api, downloadStatement, qs, toApiError } from "../lib/api";
import { formatDate } from "../lib/format";
import { usePeriod } from "../lib/period";
import { useToast } from "../lib/toast";
import type { CategoryTotal, Summary } from "../lib/types";
import { useAsync } from "../lib/useAsync";
import { useOrganization } from "../lib/useOrganization";
import { usePageTitle } from "../lib/usePageTitle";
import NotFound from "./NotFound";

function Lines({ title, rows, total }: { title: string; rows: CategoryTotal[]; total: number }) {
  return (
    <table>
      <caption>{title}</caption>
      <thead className="sr-only">
        <tr><th scope="col">Category</th><th scope="col">Entries</th><th scope="col">Amount</th></tr>
      </thead>
      <tbody>
        {rows.length === 0 && (
          <tr><td className="muted" colSpan={3}>Empty</td></tr>
        )}
        {rows.map((row) => (
          <tr key={row.category}>
            <th scope="row">{row.category}</th>
            <td className="count num">{row.count}</td>
            <td className="num">{formatCedis(row.total)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">Total</th>
          <td className="count num">{rows.reduce((n, r) => n + r.count, 0)}</td>
          <td className="num">{formatCedis(total)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

export default function Report() {
  const { orgId = "" } = useParams();
  const notify = useToast();
  const [period, setPeriod] = usePeriod();
  const { organization, error: orgError, reload: reloadOrg } = useOrganization(orgId);
  const { data, error, loading, reload } = useAsync((signal) => api<{ summary: Summary }>(`/organizations/${orgId}/summary?${qs(period)}`, { signal }), [orgId, period.from, period.to]);
  const [busy, setBusy] = useState(false);
  usePageTitle(organization ? `Report ${organization.name}` : "Report");

  if (orgError?.status === 404) return <NotFound />;
  const s = data?.summary;

  async function download() {
    setBusy(true);
    try {
      await downloadStatement(orgId, period.from, period.to);
    } catch (failure) {
      notify(toApiError(failure).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container page">
      <Crumbs items={[{ label: "Organizations", to: "/" }, { label: organization?.name ?? "…", to: `/o/${orgId}?${qs(period)}` }, { label: "Report" }]} />
      <div className="page__head">
        <h1>Report</h1>
        <button type="button" className="btn btn--primary" onClick={download} disabled={busy || !s}>
          {busy && <span className="spinner" aria-hidden="true" />} Download
        </button>
      </div>

      {orgError && <ErrorState error={orgError} onRetry={reloadOrg} />}
      <PeriodPicker period={period} onChange={setPeriod} />

      {error && !s ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !s ? (
        <Loading />
      ) : (
        <article className="statement" aria-label="Statement" aria-busy={loading}>
          <header className="statement__title">
            <h2>{organization?.name}</h2>
            <p className="muted num">{formatDate(s.from)} – {formatDate(s.to)}</p>
          </header>
          <Lines title="Revenue" rows={s.revenueByCategory} total={s.revenue} />
          <Lines title="Expenses" rows={s.expensesByCategory} total={s.expenses} />
          <div className="statement__result">
            <div className="total__result">
              <span className="total__label">Balance</span>
              <ResultPill result={s.result} />
            </div>
            <strong key={`${s.balance}`} className={`total__figure num closing closing--${s.result}`}>{formatCedis(Math.abs(s.balance))}</strong>
          </div>
        </article>
      )}
    </div>
  );
}
