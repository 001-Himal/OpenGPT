import { and, eq } from "drizzle-orm";

import { listProviders } from "@/lib/providers/index";
import {
	CreateConversationSchema,
	createConversation,
	isConversationModelEnabled,
	listConversations,
} from "@/lib/server/conversations";
import { createDb, type AppDb } from "@/lib/server/db/index";
import { projects } from "@/lib/server/db/schema";
import { requireUser, UnauthorizedError } from "@/lib/server/session";

export const runtime = "nodejs";

/**
 * GET/POST /api/conversations — thin route over the Task 9 core:
 * requireUser (401) -> Zod (400) -> provider known (400) -> core -> JSON.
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

async function requireUserId(): Promise<
	{ userId: string } | { response: Response }
> {
	try {
		const user = await requireUser();
		return { userId: user.id };
	} catch (error) {
		if (error instanceof UnauthorizedError) {
			return {
				response: Response.json({ error: "unauthorized" }, { status: 401 }),
			};
		}
		throw error;
	}
}

function invalidRequest(): Response {
	return Response.json({ error: "invalid_request" }, { status: 400 });
}

export async function GET(): Promise<Response> {
	const auth = await requireUserId();
	if ("response" in auth) return auth.response;

	const db = getDb();
	if (!db) {
		return Response.json({ error: "setup_required" }, { status: 503 });
	}

	const rows = await listConversations(db, auth.userId);
	return Response.json({ conversations: rows });
}

export async function POST(req: Request): Promise<Response> {
	const auth = await requireUserId();
	if ("response" in auth) return auth.response;

	const db = getDb();
	if (!db) {
		return Response.json({ error: "setup_required" }, { status: 503 });
	}

	let bodyUnknown: unknown;
	try {
		bodyUnknown = await req.json();
	} catch {
		return invalidRequest();
	}
	const parsed = CreateConversationSchema.safeParse(bodyUnknown);
	if (!parsed.success) return invalidRequest();
	const { title, providerId, modelId, projectId } = parsed.data;

	if (!listProviders().some((p) => p.id === providerId)) {
		return invalidRequest();
	}

	// Task 11 hardening item 1: the (providerId, modelId) pair must be a
	// registry model enabled for this caller (key configured + free or
	// paidModelsEnabled opt-in).
	if (
		!(await isConversationModelEnabled(db, auth.userId, providerId, modelId))
	) {
		return Response.json({ error: "model_not_enabled" }, { status: 400 });
	}

	if (projectId != null) {
		const projectRows = await db
			.select({ id: projects.id })
			.from(projects)
			.where(
				and(eq(projects.id, projectId), eq(projects.userId, auth.userId)),
			)
			.limit(1);
		if (projectRows.length === 0) return invalidRequest();
	}

	const row = await createConversation(db, auth.userId, {
		title,
		providerId,
		modelId,
		projectId: projectId ?? null,
	});
	return Response.json(row, { status: 201 });
}
