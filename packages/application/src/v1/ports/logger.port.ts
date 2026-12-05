export type LogFields = Readonly<Record<string, unknown>>;

/**
 * Structured logging port. `event` is a stable dotted name
 * (`inventory.sync.failed`); fields are data, never interpolated prose.
 * Implementations are responsible for redaction.
 */
export interface Logger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}
