import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as schema from "../lib/server/db/schema";
import { createAuth } from "../lib/auth";
import {
	getSessionUser,
	requireUser,
	UnauthorizedError,
} from "../lib/server/session";

const NOW = 1_700_000_000_000;

// Dummy test-only secret (never a real credential). createAuth reads
// BETTER_AUTH_SECRET from the environment at call time.
process.env.BETTER_AUTH_SECRET =
	"test-only-secret-value-for-auth-tests-do-not-use-in-prod";
process.env.BETTER_AUTH_URL = "http://localhost:3000";

function cookieHeaderFrom(res: Response): string {
	const setCookie =
		res.headers.get("set-cookie") ?? res.headers.getSetCookie?.()[0] ?? "";
	// Keep only the first `name=value` pair (the session token cookie).
	return setCookie.split(";")[0] ?? "";
}

describe("Better Auth (PGlite-backed)", () => {
	let client: PGlite;
	let pgdb: ReturnType<typeof drizzle<typeof schema>>;
	let auth: ReturnType<typeof createAuth>;
	let ownerId: string;

	beforeAll(async () => {
		client = new PGlite();
		pgdb = drizzle(client, { schema });
		await migrate(pgdb, { migrationsFolder: "./drizzle" });
		auth = createAuth(pgdb);
	}, 30_000);

	afterAll(async () => {
		await client.close();
	});

	it("(a) first sign-up succeeds and the session resolves to that user", async () => {
		const res = await auth.api.signUpEmail({
			body: {
				name: "Owner",
				email: "owner@example.com",
				password: "correct horse battery staple",
			},
			asResponse: true,
		});
		expect(res.status).toBe(200);

		const cookie = cookieHeaderFrom(res);
		expect(cookie).toContain("session_token");

		const session = await auth.api.getSession({
			headers: new Headers({ cookie }),
		});
		expect(session?.user.email).toBe("owner@example.com");
		expect(session?.user.id).toBeTruthy();
		if (!session) throw new Error("expected a resolvable session");
		ownerId = session.user.id;

		const users = await pgdb.select().from(schema.user);
		expect(users).toHaveLength(1);
		expect(users[0]?.email).toBe("owner@example.com");
	});

	it("(b) second sign-up is rejected by the single-owner lock", async () => {
		const res = await auth.api.signUpEmail({
			body: {
				name: "Intruder",
				email: "second@example.com",
				password: "another password 12345",
			},
			asResponse: true,
		});
		expect(res.status).toBe(403);

		const users = await pgdb.select().from(schema.user);
		expect(users).toHaveLength(1);
		expect(users[0]?.email).toBe("owner@example.com");
	});

	it("(c) wrong-password sign-in is rejected; correct password succeeds", async () => {
		const bad = await auth.api.signInEmail({
			body: { email: "owner@example.com", password: "wrong password 999" },
			asResponse: true,
		});
		expect(bad.status).toBe(401);

		const good = await auth.api.signInEmail({
			body: {
				email: "owner@example.com",
				password: "correct horse battery staple",
			},
			asResponse: true,
		});
		expect(good.status).toBe(200);
	});

	it("(d) owner-scoped query isolation at the db level", async () => {
		// Insert a second user row directly (bypassing the auth lock) purely
		// to prove query scoping: B's reads must never see A's rows.
		await pgdb.insert(schema.user).values({
			id: "user-b-direct",
			name: "B",
			email: "b-direct@example.com",
		});
		await pgdb.insert(schema.conversations).values({
			id: "conv-owner",
			userId: ownerId,
			title: "Owner only",
			projectId: null,
			providerId: "openrouter",
			modelId: "free-model",
			systemInstruction: null,
			archivedAt: null,
			pinned: false,
			messageCount: 0,
			lastMessageAt: null,
			createdAt: NOW,
			updatedAt: NOW,
			deletedAt: null,
		});

		const forOwner = await pgdb
			.select()
			.from(schema.conversations)
			.where(eq(schema.conversations.userId, ownerId));
		const forB = await pgdb
			.select()
			.from(schema.conversations)
			.where(eq(schema.conversations.userId, "user-b-direct"));

		expect(forOwner).toHaveLength(1);
		expect(forB).toEqual([]);
	});
});

describe("session helpers with auth unconfigured (no DATABASE_URL)", () => {
	it("getSessionUser returns null", async () => {
		await expect(getSessionUser()).resolves.toBeNull();
	});

	it("requireUser throws UnauthorizedError with status 401", async () => {
		await expect(requireUser()).rejects.toBeInstanceOf(UnauthorizedError);
		await requireUser().catch((err: unknown) => {
			expect((err as UnauthorizedError).status).toBe(401);
		});
	});
});
