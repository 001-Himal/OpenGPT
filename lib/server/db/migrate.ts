import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

/**
 * Script entry (not imported by app code paths): apply ./drizzle migrations
 * against DIRECT_URL (unpooled), falling back to DATABASE_URL.
 * Run with a TS runner, e.g. `npx tsx lib/server/db/migrate.ts`, or use
 * `npx drizzle-kit migrate` with the same env (see drizzle.config.ts).
 */
async function main(): Promise<void> {
	const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
	if (!url) {
		throw new Error(
			"migrate: DIRECT_URL (or DATABASE_URL) is not set — see .env.example",
		);
	}

	const pool = new Pool({ connectionString: url });
	const db = drizzle(pool);
	try {
		await migrate(db, {
			migrationsFolder: fileURLToPath(new URL("../../../drizzle", import.meta.url)),
		});
		console.log("migrate: done");
	} finally {
		await pool.end();
	}
}

void main().catch((error: unknown) => {
	console.error("migrate: failed", error);
	process.exitCode = 1;
});
