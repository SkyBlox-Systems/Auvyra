export type AzuraCastErrorCode =
  | "blocked_url"
  | "network"
  | "timeout"
  | "unauthorized"
  | "not_found"
  | "bad_response"
  | "rate_limited"
  | "server_error";

/**
 * Messages are safe to show to dashboard users and contain no credentials.
 * `detail` is AzuraCast's own reply, which can include server paths, so it is for
 * working out what happened and must never be shown or logged.
 */
export class AzuraCastError extends Error {
  constructor(
    public readonly code: AzuraCastErrorCode,
    message: string,
    public readonly status?: number,
    public readonly detail?: string,
  ) {
    super(message);
    this.name = "AzuraCastError";
  }
}
