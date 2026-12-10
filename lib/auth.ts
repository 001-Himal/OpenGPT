import { APIError, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";

import { createDb, type DbLike } from "./server/db/index";
import { account, session, user, verification } from "./server/db/schema";

/**
 * Better Auth instance factory (installed better-auth 1.7.30 APIs, verified
 * against node_modules types):
 *
 * - `betterAuth` + `drizzleAdapter` ("better-auth/adapters/drizzle") with the
 *   hand-matched core tables from `lib/server/db/schema.ts`.
 * - STRICT single-owner lock: a `databaseHooks.user.create.before` hook counts
 *   existing users and throws a 403 `APIError` when one already exists, so the
 *   first sign-up succeeds and every later sign-up is rejected (Task 3 brief).
 *   Throwing from the hook is the idiom used by installed plugins (admin,
 *   phone-number) — returning `false` would create the user failure without a
 *   meaningful client-facing error.
 * - Email verification is OFF (no SMTP in Phase 1).
 *
 * `createAuth` accepts any `DbLike` so tests can inject a PGlite-backed DB.
 */
export function createAuth(db: DbLike) {
	return betterAuth({
		emailAndPassword: { enabled: true },
		database: drizzleAdapter(db, {
			provider: "pg",
			schema: { user, session, account, verification },
		}),
		secret: process.env.BETTER_AUTH_SECRET,
		baseURL: process.env.BETTER_AUTH_URL,
		databaseHooks: {
			user: {
				create: {
					before: async () => {
						const existing = await db
							.select({ id: user.id })
							.from(user)
							.limit(1);
						if (existing.length > 0) {
							throw new APIError("FORBIDDEN", {
								code: "SINGLE_OWNER_LOCKED",
								message:
									"This workspace already has an owner account. Sign in instead.",
							});
						}
					},
				},
			},
		},
	});
}

/**
 * App-wide auth singleton.
 *
 * Built from `createDb(process.env.DATABASE_URL)` ONLY when DATABASE_URL is
 * set; otherwise `null`. The catch-all route (`app/api/auth/[...all]`) turns
 * the null case into `503 { error: "setup_required" }`, and the session
 * helpers treat it as "signed out". This keeps `next build` green with no
 * database configured (fresh clone / CI without env) and never opens a pg
 * pool at import time.
 */
export const auth = process.env.DATABASE_URL
	? createAuth(createDb(process.env.DATABASE_URL))
	: null;
