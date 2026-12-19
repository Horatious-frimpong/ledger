import { useState, type FormEvent } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { ALL_CATEGORIES, LIMITS, type Kind } from "../../shared/constants";
import { formatCedis } from "../../shared/money";
import { Crumbs } from "../components/Crumbs";
import { PeriodPicker } from "../components/PeriodPicker";
import { Pagination } from "../components/Pagination";
import { ResultPill } from "../components/Result";
import { Empty, ErrorState, Loading } from "../components/States";
import { api, qs } from "../lib/api";
import { formatDate } from "../lib/format";
import { usePeriod } from "../lib/period";
import type { Entry, Paged, Summary, UsedCategories } from "../lib/types";
import { useAsync } from "../lib/useAsync";
import { useOrganization } from "../lib/useOrganization";
import { usePageTitle } from "../lib/usePageTitle";
import NotFound from "./NotFound";

export default function Organization() {
  const { orgId = "" } = useParams();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [period, setPeriod] = usePeriod();
  const { organization, error: orgError, reload: reloadOrg } = useOrganization(orgId);
  usePageTitle(organization?.name);

  const kind = (["revenue", "expense"] as const).find((k) => k === params.get("kind"));
  const category = params.get("category")?.slice(0, LIMITS.categoryMax) || undefined;
  const q = params.get("q") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const [text, setText] = useState(q);

  const summary = useAsync((signal) => api<{ summary: Summary }>(`/organizations/${orgId}/summary?${qs(period)}`, { signal }), [orgId, period.from, period.to]);
  const used = useAsync((signal) => api<UsedCategories>(`/organizations/${orgId}/categories`, { signal }), [orgId]);
  const categoryOptions = [...new Set([...ALL_CATEGORIES, ...(used.data?.revenue ?? []), ...(used.data?.expense ?? []), ...(category ? [category] : [])])].sort((a, b) => a.localeCompare(b));
  const entries = useAsync(
    (signal) => api<Paged<Entry>>(`/organizations/${orgId}/entries?${qs({ ...period, kind, category, q, page, limit: LIMITS.pageSize })}`, { signal }),
    [orgId, period.from, period.to, kind, category, q, page],
  );

  function change(updates: Record<string, string | undefined>) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(updates)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      if (!("page" in updates)) next.delete("page");
      return next;
    }, { replace: true });
  }

  function search(event: FormEvent) {
    event.preventDefault();
    change({ q: text.trim() || undefined });
  }

  if (orgError?.status === 404) return <NotFound />;
  const s = summary.data?.summary;
  const here = location.search;
  const filtered = Boolean(kind || category || q);

  return (
    <div className="container page">
      <Crumbs items={[{ label: "Organizations", to: "/" }, { label: organization?.name ?? "…" }]} />
      <div className="page__head">
        <h1>{organization?.name ?? "…"}</h1>
        <div className="btn-row">
          <Link to={{ pathname: `/o/${orgId}/add`, search: here }} state={{ kind: kind ?? "revenue" }} className="btn btn--primary">Add</Link>
          <Link to={{ pathname: `/o/${orgId}/report`, search: qs(period) }} className="btn btn--secondary">Report</Link>
          <Link to={`/o/${orgId}/assistant`} className="btn btn--secondary">Assistant</Link>
          {organization && !organization.personal && <Link to={`/o/${orgId}/edit`} className="btn btn--ghost">Edit</Link>}
        </div>
      </div>

      {orgError && <ErrorState error={orgError} onRetry={reloadOrg} />}

      <PeriodPicker period={period} onChange={setPeriod} />

      {summary.error && !s ? (
        <ErrorState error={summary.error} onRetry={summary.reload} />
      ) : !s ? (
        <Loading />
      ) : (
        <section className="totals" aria-label="Totals" aria-busy={summary.loading}>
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
      )}

      <h2 className="sr-only">Entries</h2>
      <div className="filters">
        <div className="segmented" role="group" aria-label="Type">
          {([["", "All"], ["revenue", "Revenue"], ["expense", "Expenses"]] as [Kind | "", string][]).map(([value, label]) => (
            <button key={label} type="button" aria-pressed={(kind ?? "") === value} onClick={() => change({ kind: value || undefined })}>
              {label}
            </button>
          ))}
        </div>
        <label className="sr-only" htmlFor="category">Category</label>
        <select id="category" className="select" value={category ?? ""} onChange={(e) => change({ category: e.target.value || undefined })}>
          <option value="">Category</option>
          {categoryOptions.map((name) => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>
        <form className="toolbar__search" role="search" onSubmit={search} style={{ flex: "1 1 14rem" }}>
          <label className="sr-only" htmlFor="entry-search">Search</label>
          <input id="entry-search" className="input" type="search" value={text} maxLength={LIMITS.searchMax} onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="btn btn--secondary">Search</button>
        </form>
      </div>

      {entries.error && !entries.data ? (
        <ErrorState error={entries.error} onRetry={entries.reload} />
      ) : !entries.data ? (
        <Loading />
      ) : entries.data.items.length === 0 ? (
        <Empty title="Empty">
          {filtered ? (
            <button type="button" className="btn btn--secondary" onClick={() => { setText(""); change({ kind: undefined, category: undefined, q: undefined }); }}>All</button>
          ) : (
            <Link to={{ pathname: `/o/${orgId}/add`, search: here }} className="btn btn--primary">Add</Link>
          )}
        </Empty>
      ) : (
        <>
          <ul className="entry-list" aria-busy={entries.loading}>
            {entries.data.items.map((entry) => (
              <li key={entry.id} className="entry">
                <time className="entry__date num" dateTime={entry.happenedOn}>{formatDate(entry.happenedOn)}</time>
                <span className="entry__what">
                  <span className="entry__category">{entry.category}</span>
                  {entry.note && <span className="entry__note">{entry.note}</span>}
                  {entry.description && <span className="entry__description">{entry.description}</span>}
                </span>
                <span className={`entry__amount entry__amount--${entry.kind} num`}>
                  <span className="sr-only">{entry.kind === "revenue" ? "Revenue" : "Expense"} </span>
                  {entry.kind === "revenue" ? "+" : "−"} {formatCedis(entry.amount)}
                </span>
                <Link to={{ pathname: `/o/${orgId}/entries/${entry.id}`, search: here }} className="btn btn--ghost btn--small">Edit</Link>
              </li>
            ))}
          </ul>
          <Pagination page={entries.data.page} pageSize={entries.data.limit} total={entries.data.total} onChange={(next) => change({ page: String(next) })} />
        </>
      )}
    </div>
  );
}
