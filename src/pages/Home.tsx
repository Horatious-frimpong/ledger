import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { LIMITS } from "../../shared/constants";
import { formatCedis } from "../../shared/money";
import { Empty, ErrorState, Loading } from "../components/States";
import { Pagination } from "../components/Pagination";
import { ResultPill } from "../components/Result";
import { api, qs } from "../lib/api";
import { usePeriod } from "../lib/period";
import type { OrganizationRow, Paged } from "../lib/types";
import { useAsync } from "../lib/useAsync";
import { usePageTitle } from "../lib/usePageTitle";
import type { Overview } from "./All";

export default function Home() {
  usePageTitle(undefined);
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const [text, setText] = useState(q);

  const { data, error, loading, reload } = useAsync(
    (signal) => api<Paged<OrganizationRow>>(`/organizations?${qs({ q, page, limit: LIMITS.pageSize })}`, { signal }),
    [q, page],
  );

  // The combined figures and Personal sit above the organizations (not while searching or on later pages).
  const [period] = usePeriod();
  const overview = useAsync((signal) => api<Overview>(`/overview?${qs(period)}`, { signal }), [period.from, period.to]);
  const personal = overview.data?.spaces.find((space) => space.personal);
  const combined = overview.data?.summary;
  const showTop = !q && page === 1 && Boolean(combined);

  function search(event: FormEvent) {
    event.preventDefault();
    setParams(text.trim() ? { q: text.trim() } : {});
  }

  const showTools = Boolean(q) || (data?.total ?? 0) > 0;

  return (
    <div className="container page">
      <div className="page__head">
        <h1>Organizations</h1>
        <Link to="/new" className="btn btn--primary">Add</Link>
      </div>

      {showTools && (
        <form className="toolbar" role="search" onSubmit={search}>
          <div className="toolbar__search">
            <label className="sr-only" htmlFor="org-search">Search</label>
            <input id="org-search" className="input" type="search" value={text} maxLength={LIMITS.searchMax} onChange={(e) => setText(e.target.value)} />
            <button type="submit" className="btn btn--secondary">Search</button>
          </div>
        </form>
      )}

      {showTop && combined && (
        <ul className="ledger-list ledger-list--top">
          <li>
            <Link to="/all" className="ledger-row">
              <span className="ledger-row__name">All</span>
              <span className="ledger-row__figures num">
                <span>Revenue {formatCedis(combined.revenue)}</span>
                <span>Expenses {formatCedis(combined.expenses)}</span>
              </span>
              <span className="ledger-row__balance">
                <span className="balance-figure num">{formatCedis(combined.balance)}</span>
                <ResultPill result={combined.result} />
              </span>
            </Link>
          </li>
          {personal && (
            <li>
              <Link to={`/o/${personal.id}`} className="ledger-row">
                <span className="ledger-row__name">{personal.name}</span>
                <span className="ledger-row__figures num">
                  <span>Revenue {formatCedis(personal.revenue)}</span>
                  <span>Expenses {formatCedis(personal.expenses)}</span>
                </span>
                <span className="ledger-row__balance">
                  <span className="balance-figure num">{formatCedis(personal.balance)}</span>
                  <ResultPill result={personal.result} />
                </span>
              </Link>
            </li>
          )}
        </ul>
      )}

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : data.items.length === 0 ? (
        <Empty title="Empty">
          {q ? <Link to="/" className="btn btn--secondary">All</Link> : <Link to="/new" className="btn btn--primary">Add</Link>}
        </Empty>
      ) : (
        <>
          <ul className="ledger-list" aria-busy={loading}>
            {data.items.map((org) => (
              <li key={org.id}>
                <Link to={`/o/${org.id}`} className="ledger-row">
                  <span className="ledger-row__name">{org.name}</span>
                  <span className="ledger-row__figures num">
                    <span>Revenue {formatCedis(org.revenue)}</span>
                    <span>Expenses {formatCedis(org.expenses)}</span>
                  </span>
                  <span className="ledger-row__balance">
                    <span className="balance-figure num">{formatCedis(org.balance)}</span>
                    <ResultPill result={org.result} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Pagination
            page={data.page}
            pageSize={data.limit}
            total={data.total}
            onChange={(next) => setParams(q ? { q, page: String(next) } : { page: String(next) })}
          />
        </>
      )}
    </div>
  );
}
