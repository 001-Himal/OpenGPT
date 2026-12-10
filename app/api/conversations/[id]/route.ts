import { listProviders } from "@/lib/providers/index";
import {
	PatchConversationSchema,
	deleteConversation,
	getConversation,
	isConversationModelEnabled,
	patchConversation,
} from "@/lib/server/conversations";
import { createDb, type AppDb } from "@/lib/server/db/index";
import { requireUser, UnauthorizedError } from "@/lib/server/session";

export const runtime = "nodejs";

/**
 * GET/PATCH/DELETE /api/conversations/[id] — thin route over the Task 9
 * core: requireUser (401) -> Zod (400) -> provider known (400) -> core;
 * core null (absent / another user's / tombstoned) -> 404 not_found.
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

function notFound(): Response {
	return Response.json({ error: "not_found" }, { status: 404 });
}

function setupRequired(): Response {
	return Response.json({ error: "setup_required" }, { status: 503 });
}

interface RouteContext {
	params: Promise<{ id: string }>;
}

export async function GET(
	_req: Request,
	ctx: RouteContext,
): Promise<Response> {
	const auth = await requireUserId();
	if ("response" in auth) return auth.response;

	const db = getDb();
	if (!db) return setupRequired();

	const { id } = await ctx.params;
	const row = await getConversation(db, auth.userId, id);
	if (!row) return notFound();
	return Response.json(row);
}

export async function PATCH(
	req: Request,
	ctx: RouteContext,
): Promise<Response> {
	const auth = await requireUserId();
	if ("response" in auth) return auth.response;

	const db = getDb();
	if (!db) return setupRequired();

	let bodyUnknown: unknown;
	try {
		bodyUnknown = await req.json();
	} catch {
		return invalidRequest();
	}
	const parsed = PatchConversationSchema.safeParse(bodyUnknown);
	if (!parsed.success) return invalidRequest();

	const { id } = await ctx.params;

	if (
		parsed.data.providerId !== undefined &&
		!listProviders().some((p) => p.id === parsed.data.providerId)
	) {
		return invalidRequest();
	}

	// Task 11 hardening item 1: when provider and/or model changes, the
	// effective pair (patched value winning over the stored one) must be
	// enabled for this caller. Single-field patches need the stored row to
	// resolve the pair; a missing/cross-user row 404s here exactly as the
	// core patch below would.
	if (
		parsed.data.providerId !== undefined ||
		parsed.data.modelId !== undefined
	) {
		let providerId = parsed.data.providerId;
		let modelId = parsed.data.modelId;
		if (providerId === undefined || modelId === undefined) {
			const existing = await getConversation(db, auth.userId, id);
			if (!existing) return notFound();
			providerId ??= existing.providerId;
			modelId ??= existing.modelId;
		}
		if (
			!(await isConversationModelEnabled(
				db,
				auth.userId,
				providerId,
				modelId,
			))
		) {
			return Response.json({ error: "model_not_enabled" }, { status: 400 });
		}
	}

	const row = await patchConversation(db, auth.userId, id, parsed.data);
	if (!row) return notFound();
	return Response.json(row);
}

export async function DELETE(
	_req: Request,
	ctx: RouteContext,
): Promise<Response> {
	const auth = await requireUserId();
	if ("response" in auth) return auth.response;

	const db = getDb();
	if (!db) return setupRequired();

	const { id } = await ctx.params;
	const result = await deleteConversation(db, auth.userId, id);
	if (!result) return notFound();
	return Response.json(result);
}
