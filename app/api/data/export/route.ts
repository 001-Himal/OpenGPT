import { createDb, type AppDb } from "@/lib/server/db/index";
import { requireUser, UnauthorizedError } from "@/lib/server/session";
import { exportUserData } from "@/lib/server/data";

export const runtime = "nodejs";

/**
 * GET /api/data/export — the caller's full v1 export bundle as a JSON
 * download (Content-Disposition: attachment; himal-export.json).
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

export async function GET(): Promise<Response> {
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

	const bundle = await exportUserData(db, user.id);
	return new Response(JSON.stringify(bundle), {
		status: 200,
		headers: {
			"content-type": "application/json",
			"content-disposition": 'attachment; filename="himal-export.json"',
		},
	});
}
