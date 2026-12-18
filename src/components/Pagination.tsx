export function Pagination({ page, pageSize, total, onChange }: { page: number; pageSize: number; total: number; onChange: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="pagination" aria-label="Pages">
      <button type="button" className="btn btn--secondary btn--small" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Previous
      </button>
      <span className="num" aria-live="polite">
        {page} / {pages}
      </span>
      <button type="button" className="btn btn--secondary btn--small" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        Next
      </button>
    </nav>
  );
}
