import { headers } from "next/headers";

import { auth } from "../auth";

/** Thrown by `requireUser()` when no signed-in owner session exists. */
export class UnauthorizedError extends Error {
	readonly status = 401;

	constructor(message = "Unauthorized") {
		super(message);
		this.name = "UnauthorizedError";
	}
}

export interface SessionUser {
	id: string;
	email: string;
}

/**
 * Resolve the signed-in owner from the request cookies via Better Auth.
 * Returns null when signed out or when auth is unconfigured (no
 * DATABASE_URL — the `auth` singleton is null). Never trust a userId from a
 * request body; this is the only sanctioned source of the caller's identity.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
	if (!auth) return null;
	const session = await auth.api.getSession({ headers: await headers() });
	if (!session?.user) return null;
	return { id: session.user.id, email: session.user.email };
}

/**
 * Like `getSessionUser`, but throws `UnauthorizedError` (status 401) when
 * there is no signed-in owner. Route handlers catch it and return 401 JSON.
 */
export async function requireUser(): Promise<SessionUser> {
	const user = await getSessionUser();
	if (!user) throw new UnauthorizedError();
	return user;
}
