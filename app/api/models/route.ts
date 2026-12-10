import { eq } from "drizzle-orm";

import { listAllModels, listProviders } from "@/lib/providers/index";
import { createDb, type AppDb } from "@/lib/server/db/index";
import { userSettings } from "@/lib/server/db/schema";
import { requireUser, UnauthorizedError } from "@/lib/server/session";

export const runtime = "nodejs";

/**
 * GET /api/models — provider list + runtime-selectable model registry.
 * `paidEnabled` comes from the user's own settings row (missing row ⇒
 * false); providers' `configured` flags reflect server env presence only.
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

	const rows = await db
		.select({ paidModelsEnabled: userSettings.paidModelsEnabled })
		.from(userSettings)
		.where(eq(userSettings.id, user.id))
		.limit(1);
	const paidEnabled = rows[0]?.paidModelsEnabled ?? false;

	return Response.json({
		providers: listProviders(),
		models: listAllModels({ paidEnabled }),
	});
}
