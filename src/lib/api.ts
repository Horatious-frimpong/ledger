export class ApiError extends Error {
  status: number;
  fields: Record<string, string>;
  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

type Options = { method?: string; body?: unknown; signal?: AbortSignal };

/** Call the JSON API on this same origin. Always throws ApiError on failure. The server's messages are single words. */
export async function api<T>(path: string, { method = "GET", body, signal }: Options = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: "same-origin",
      signal,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError(0, "Offline");
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // Not JSON, e.g. a gateway timeout page.
  }
  if (response.ok) return data as T;

  const payload = (data ?? {}) as { error?: string; fields?: Record<string, string> };
  throw new ApiError(response.status, payload.error ?? "Failed", payload.fields ?? {});
}

export const toApiError = (error: unknown): ApiError => (error instanceof ApiError ? error : new ApiError(0, "Failed"));

/** Build a query string, leaving out empty values. */
export function qs(values: Record<string, string | number | undefined | null>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  return params.toString();
}

/** Download the PDF statement. Throws ApiError if the server refuses. */
export async function downloadStatement(organizationId: string | null, from: string, to: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`/api/${organizationId ? `organizations/${organizationId}` : "overview"}/report.pdf?${qs({ from, to })}`, { credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "Offline");
  }
  if (!response.ok) {
    let message = "Failed";
    try {
      message = ((await response.json()) as { error?: string }).error ?? message;
    } catch {
      // keep the default
    }
    throw new ApiError(response.status, message);
  }
  const blob = await response.blob();
  const named = /filename\*=UTF-8''([^;]+)/i.exec(response.headers.get("content-disposition") ?? "");
  let filename = `Statement ${from} to ${to}.pdf`;
  if (named?.[1]) {
    try {
      filename = decodeURIComponent(named[1]);
    } catch {
      // keep the default
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
