import { createDb, type AppDb } from "@/lib/server/db/index";
import { requireUser, UnauthorizedError } from "@/lib/server/session";
import { importUserData } from "@/lib/server/data";
import { ExportImportError, parseExportBundle } from "@/lib/data/export-import";

export const runtime = "nodejs";

/**
 * POST /api/data/import — validate the whole bundle first
 * (400 invalid_export on any ExportImportError), then import in one
 * transaction (500 import_failed on any DB error; nothing partial).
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

	let body: unknown;
	try {
		body = await req.json();
	} catch {
		return Response.json({ error: "invalid_export" }, { status: 400 });
	}

	let bundle: ReturnType<typeof parseExportBundle>;
	try {
		bundle = parseExportBundle(body);
	} catch (error) {
		if (error instanceof ExportImportError) {
			return Response.json({ error: "invalid_export" }, { status: 400 });
		}
		throw error;
	}

	try {
		const result = await importUserData(db, user.id, bundle);
		return Response.json(result);
	} catch {
		return Response.json({ error: "import_failed" }, { status: 500 });
	}
}
