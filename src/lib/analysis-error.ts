export type FailureCode =
  | "not_configured"
  | "invalid_provider"
  | "authentication"
  | "permission"
  | "model_not_found"
  | "timeout"
  | "network"
  | "rate_limited"
  | "provider_unavailable"
  | "provider"
  | "bad_output";

export class AnalysisError extends Error {
  constructor(
    public code: FailureCode,
    /** Safe to write to server logs: no request text, no secrets. */
    public detail?: string,
    public retryAfterSeconds?: number,
  ) {
    super(code);
  }
}
