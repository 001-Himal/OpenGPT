import { PushBodySchema } from "@/lib/sync/protocol";
import { createDb, type AppDb } from "@/lib/server/db/index";
import { requireUser, UnauthorizedError } from "@/lib/server/session";
import { applyPush } from "@/lib/server/sync";

export const runtime = "nodejs";

/**
 * POST /api/sync/push — thin route over the sync core: requireUser (401)
 * -> Zod parse (400) -> applyPush(db, sessionUserId, body) -> JSON
 * `{applied, conflicts}`. Client-sent userIds are ignored by the core.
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

export async function POST(req: Request): Promise<Response> {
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

	let bodyUnknown: unknown;
	try {
		bodyUnknown = await req.json();
	} catch {
		return Response.json({ error: "invalid_request" }, { status: 400 });
	}
	const parsed = PushBodySchema.safeParse(bodyUnknown);
	if (!parsed.success) {
		return Response.json({ error: "invalid_request" }, { status: 400 });
	}

	const result = await applyPush(db, user.id, parsed.data);
	return Response.json(result);
}
