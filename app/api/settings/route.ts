import { createDb, type AppDb } from "@/lib/server/db/index";
import { requireUser, UnauthorizedError } from "@/lib/server/session";
import {
	getUserSettings,
	SettingsPatchSchema,
	upsertUserSettings,
} from "@/lib/server/data";

export const runtime = "nodejs";

/**
 * GET/PATCH /api/settings — thin routes over lib/server/data:
 * requireUser (401) -> getUserSettings (row or defaults object) /
 * Zod partial (400) -> upsert (version++) -> client-shape row.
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

async function requireDbUser(): Promise<
	{ user: Awaited<ReturnType<typeof requireUser>>; db: AppDb } | Response
> {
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
	return { user, db };
}

export async function GET(): Promise<Response> {
	const resolved = await requireDbUser();
	if (resolved instanceof Response) return resolved;
	const row = await getUserSettings(resolved.db, resolved.user.id);
	return Response.json(row);
}

export async function PATCH(req: Request): Promise<Response> {
	const resolved = await requireDbUser();
	if (resolved instanceof Response) return resolved;

	let body: unknown;
	try {
		body = await req.json();
	} catch {
		return Response.json({ error: "invalid_request" }, { status: 400 });
	}
	const parsed = SettingsPatchSchema.safeParse(body);
	if (!parsed.success) {
		return Response.json({ error: "invalid_request" }, { status: 400 });
	}

	const row = await upsertUserSettings(resolved.db, resolved.user.id, parsed.data);
	return Response.json(row);
}
