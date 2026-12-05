/** Injected time source. Use cases never call `Date.now()` directly. */
export interface Clock {
  now(): Date;
}
