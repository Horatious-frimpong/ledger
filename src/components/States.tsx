import type { ReactNode } from "react";
import type { ApiError } from "../lib/api";

export function Loading() {
  return (
    <p className="muted" role="status" style={{ display: "flex", gap: "0.6rem", alignItems: "center", padding: "2rem 0" }}>
      <span className="spinner" aria-hidden="true" /> Loading
    </p>
  );
}

export function ErrorState({ error, onRetry }: { error: ApiError; onRetry?: () => void }) {
  return (
    <div className="alert" role="alert">
      <strong>{error.message}</strong>
      {onRetry && (
        <button type="button" className="btn btn--secondary btn--small" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}
