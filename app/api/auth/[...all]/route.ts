import { toNextJsHandler } from "better-auth/next-js";

import { auth } from "@/lib/auth";

/**
 * Catch-all Better Auth handler (`/api/auth/*`).
 *
 * When auth is unconfigured (no DATABASE_URL — `auth` singleton is null),
 * both methods answer `503 { error: "setup_required" }` instead of crashing,
 * so the app shell and auth pages render before the database is wired up.
 */
const handlers = auth ? toNextJsHandler(auth.handler) : null;

function setupRequired(): Response {
	return Response.json({ error: "setup_required" }, { status: 503 });
}

export function GET(request: Request): Promise<Response> | Response {
	return handlers ? handlers.GET(request) : setupRequired();
}

export function POST(request: Request): Promise<Response> | Response {
	return handlers ? handlers.POST(request) : setupRequired();
}
