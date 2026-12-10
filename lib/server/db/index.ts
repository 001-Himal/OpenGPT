import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { Pool } from "pg";
import * as schema from "./schema";

export { schema };
export * from "./schema";

/** App-runtime Drizzle DB over a `pg` Pool (Neon pooled DATABASE_URL). */
export type AppDb = NodePgDatabase<typeof schema>;

/**
 * Any schema-carrying Drizzle DB usable by app code. Tests inject a
 * PGlite-backed instance (`drizzle(client, { schema })` from
 * `drizzle-orm/pglite`) where an AppDb is expected — e.g. the Better Auth
 * Drizzle adapter (Task 3) and sync routes (Task 5) accept DbLike.
 */
export type DbLike = AppDb | PgliteDatabase<typeof schema>;

/**
 * Create a DB from a pooled connection URL (Neon DATABASE_URL). The caller
 * owns the underlying pool (`db.$client.end()` to close). Never hard-code
 * URLs — pass `process.env.DATABASE_URL` (validated by the caller).
 */
export function createDb(url: string): AppDb {
	const pool = new Pool({ connectionString: url });
	return drizzle(pool, { schema });
}

/** Wrap an existing `pg` Pool (e.g. shared pool in route handlers). */
export function createDbFromClient(client: Pool): AppDb {
	return drizzle(client, { schema });
}
