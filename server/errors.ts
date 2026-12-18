/**
 * An error whose message is safe to show on screen. On-screen words are kept to one word, so
 * the messages below are the only wording the server ever sends.
 */
export class AppError extends Error {
  status: number;
  fields?: Record<string, string>;

  constructor(status: number, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export const WORDS = {
  missing: "Missing",
  exists: "Exists",
  check: "Check",
  blocked: "Blocked",
  wait: "Wait",
  large: "Large",
  failed: "Failed",
  unavailable: "Unavailable",
} as const;
