import { drizzle } from "drizzle-orm/neon-http";

export function createDatabase(url: string) {
  return drizzle(url);
}

export type Database = ReturnType<typeof createDatabase>;

/**
 * Shared connection used by the composition roots. Prefer `createDatabase`
 * when a caller needs an isolated instance (tests, scripts).
 */
export const db = createDatabase(process.env.DATABASE_URL ?? "");
