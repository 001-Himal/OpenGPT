import { createDb, type AppDb } from "@/lib/server/db/index";
import { requireUser, UnauthorizedError } from "@/lib/server/session";
import { fetchPull } from "@/lib/server/sync";

export const runtime = "nodejs";

/**
 * GET /api/sync/pull?since=<int> — thin route over the sync core:
 * requireUser (401) -> validate `since` is an int >= 0 (else 400) ->
 * fetchPull(db, sessionUserId, since) -> JSON pull response
 * (rows with updated_at > since, incl. tombstones, + serverTime).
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

export async function GET(req: Request): Promise<Response> {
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

	const sinceParam = new URL(req.url).searchParams.get("since");
	if (sinceParam === null || !/^\d+$/.test(sinceParam)) {
		return Response.json({ error: "invalid_request" }, { status: 400 });
	}
	const since = Number(sinceParam);
	if (!Number.isSafeInteger(since) || since < 0) {
		return Response.json({ error: "invalid_request" }, { status: 400 });
	}

	const result = await fetchPull(db, user.id, since);
	return Response.json(result);
}
