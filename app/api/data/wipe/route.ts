import { createDb, type AppDb } from "@/lib/server/db/index";
import { requireUser, UnauthorizedError } from "@/lib/server/session";
import { wipeUserData } from "@/lib/server/data";

export const runtime = "nodejs";

/**
 * POST /api/data/wipe — tombstone (soft-delete) all of the caller's
 * app data in one transaction (auth rows kept) -> { ok: true, counts }.
 * Tombstones (not hard deletes) stop stale devices resurrecting data.
 */

// Cached app DB (created lazily; `next build` must stay green with no env).
let cachedDb: AppDb | null = null;
function getDb(): AppDb | null {
	if (cachedDb) return cachedDb;
	const url = process.env.DATABASE_URL;
	if (!url) return null;
	cachedDb = createDb(url);
	return cachedDb;
}

export async function POST(): Promise<Response> {
	let user: Awaited<ReturnType<typeof requireUser>>;
	try {
		user = await requireUser();
	} catch (error) {
		if (error instanceof UnauthorizedError) {
			return Response.json({ error: "unauthorized" }, { status: 401 });
		}
		throw error;
	}

	const db = getDb();
	if (!db) {
		return Response.json({ error: "setup_required" }, { status: 503 });
	}

	try {
		const counts = await wipeUserData(db, user.id);
		return Response.json({ ok: true, counts });
	} catch {
		return Response.json({ error: "wipe_failed" }, { status: 500 });
	}
}
