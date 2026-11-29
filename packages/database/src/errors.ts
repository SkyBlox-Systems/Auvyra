import { redactCredentials } from "@auvyra/config";

/**
 * Do not use `instanceof` on these outside this package. Next compiles a package
 * once per server layer, while the database connection is a process-wide
 * singleton, so an error can come from a different copy of its class than the
 * one you imported. Use the `is*Error` guards, which compare `code`.
 */
export type DatabaseErrorCode = "not_found" | "conflict" | "unsupported_provider" | "connection" | "database";

export class DatabaseError extends Error {
  readonly code: DatabaseErrorCode = "database";

  constructor(message: string, options?: ErrorOptions) {
    super(redactCredentials(message), options);
    this.name = "DatabaseError";
  }
}

export class NotFoundError extends DatabaseError {
  override readonly code = "not_found";

  constructor(public readonly entity: string, public readonly id: string) {
    super(`${entity} ${id} was not found`);
    this.name = "NotFoundError";
  }
}

export class ConflictError extends DatabaseError {
  override readonly code = "conflict";

  constructor(public readonly entity: string, public readonly fields: string[]) {
    super(`${entity} with the same ${fields.join(", ")} already exists`);
    this.name = "ConflictError";
  }
}

export class UnsupportedProviderError extends DatabaseError {
  override readonly code = "unsupported_provider";

  constructor(message: string) {
    super(message);
    this.name = "UnsupportedProviderError";
  }
}

/** Deliberately omits the driver's cause, which can embed the connection string. */
export class DatabaseConnectionError extends DatabaseError {
  override readonly code = "connection";

  constructor(message: string) {
    super(message);
    this.name = "DatabaseConnectionError";
  }
}

const hasCode = (error: unknown, code: DatabaseErrorCode) => (error as { code?: unknown } | null)?.code === code;

export const isConflictError = (error: unknown): error is ConflictError => hasCode(error, "conflict");
export const isNotFoundError = (error: unknown): error is NotFoundError => hasCode(error, "not_found");
