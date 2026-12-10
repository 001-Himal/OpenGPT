import { createAuthClient } from "better-auth/react";

/**
 * Browser auth client (installed better-auth 1.7.30 `better-auth/react`).
 *
 * Base URL: an explicit public URL when provided, otherwise the current
 * origin (same-origin `/api/auth` in dev and production). `BETTER_AUTH_URL`
 * is a server-only env var and is not inlined into client bundles, so the
 * `NEXT_PUBLIC_` spelling is honored first; the plain name is kept as a
 * fallback for non-Next embedding.
 */
export const authClient = createAuthClient({
	baseURL:
		process.env.NEXT_PUBLIC_BETTER_AUTH_URL ??
		process.env.BETTER_AUTH_URL ??
		(typeof window !== "undefined" ? window.location.origin : undefined),
});
