import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";

import * as schema from "../lib/server/db/schema";

/**
 * Route-handler live tests (Task 11 hardening item 3): invoke the real
 * conversation + chat route handlers with a mocked session module and a
 * mocked db module backed by PGlite. Asserts 401 unauthenticated, 400 bad
 * body / unknown provider, 400 model_not_enabled (Task 11 hardening
 * item 1), create 201 shape, and cross-user 404s.
 */

const mocks = vi.hoisted(() => {
	class UnauthorizedError extends Error {
		readonly status = 401;
		constructor(message = "Unauthorized") {
			super(message);
			this.name = "UnauthorizedError";
		}
	}
	return {
		UnauthorizedError,
		requireUser: vi.fn(),
		db: null as unknown,
		capturedChatRequests: [] as Array<{
			modelId: string;
			messages: Array<{ role: string; content: string }>;
		}>,
	};
});

vi.mock("@/lib/server/session", () => ({
	requireUser: mocks.requireUser,
	UnauthorizedError: mocks.UnauthorizedError,
}));

vi.mock("@/lib/server/db/index", () => ({
	createDb: () => mocks.db,
	createDbFromClient: () => mocks.db,
}));

// Capture the ChatRequest the route hands the adapter (final-review
// Issue 1), keeping the real registry/env logic for everything else.
vi.mock("@/lib/providers/index", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("@/lib/providers/index")>();
	return {
		...actual,
		getAdapter: (providerId: string) => {
			if (!actual.listProviders().some((p) => p.id === providerId)) {
				throw new Error("unknown provider");
			}
			return {
				id: providerId,
				kind: "openai-compatible" as const,
				listModels: async () => [],
				streamChat: async function* (req: {
					modelId: string;
					messages: Array<{ role: string; content: string }>;
				}) {
					mocks.capturedChatRequests.push(req);
					yield { type: "text-delta" as const, text: "ok" };
					yield {
						type: "done" as const,
						modelId: req.modelId,
						userMessageId: "",
					};
				},
			};
		},
	};
});

// Imports after vi.mock registration (hoisted by vitest regardless).
import { POST as chatPOST } from "../app/api/chat/route";
import { GET as listGET, POST as createPOST } from "../app/api/conversations/route";
import {
	DELETE as itemDELETE,
	GET as itemGET,
	PATCH as itemPATCH,
} from "../app/api/conversations/[id]/route";

const USER_A = "user-a";
const USER_B = "user-b";
const FREE_MODEL = "meta-llama/llama-3.3-70b-instruct:free";
const PAID_MODEL = "anthropic/claude-sonnet-4";
const MISSING_UUID = "00000000-0000-4000-8000-000000000000";

function jsonReq(method: string, body?: unknown): Request {
	return new Request("http://localhost/api/conversations", {
		method,
		headers: { "content-type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
}

function ctx(id: string): { params: Promise<{ id: string }> } {
	return { params: Promise.resolve({ id }) };
}

describe("conversation route handlers (mocked session + PGlite db)", () => {
	let client: PGlite;
	let pgdb: ReturnType<typeof drizzle<typeof schema>>;
	const savedEnv = {
		DATABASE_URL: process.env.DATABASE_URL,
		OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
		DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
	};

	beforeAll(async () => {
		client = new PGlite();
		pgdb = drizzle(client, { schema });
		await migrate(pgdb, { migrationsFolder: "./drizzle" });
		await pgdb.insert(schema.user).values([
			{ id: USER_A, name: "A", email: "a@example.com" },
			{ id: USER_B, name: "B", email: "b@example.com" },
		]);
		mocks.db = pgdb;
		// Routes lazily createDb(DATABASE_URL); the mock ignores the value.
		process.env.DATABASE_URL = "postgresql://mocked-for-handler-tests";
		process.env.OPENROUTER_API_KEY = "fake-openrouter-key-for-test";
		delete process.env.DEEPSEEK_API_KEY;
	}, 30_000);

	afterAll(async () => {
		for (const [key, value] of Object.entries(savedEnv)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
		await client.close();
	});

	beforeEach(async () => {
		await pgdb.delete(schema.messages);
		await pgdb.delete(schema.conversations);
		await pgdb.delete(schema.userSettings);
		mocks.capturedChatRequests.length = 0;
		mocks.requireUser.mockReset();
		mocks.requireUser.mockResolvedValue({
			id: USER_A,
			email: "a@example.com",
		});
	});

	it("unauthenticated: every handler returns 401", async () => {
		mocks.requireUser.mockRejectedValue(new mocks.UnauthorizedError());

		const list = await listGET();
		expect(list.status).toBe(401);

		const create = await createPOST(
			jsonReq("POST", { providerId: "openrouter", modelId: FREE_MODEL }),
		);
		expect(create.status).toBe(401);

		expect((await itemGET(jsonReq("GET"), ctx("x"))).status).toBe(401);
		expect(
			(await itemPATCH(jsonReq("PATCH", { title: "t" }), ctx("x"))).status,
		).toBe(401);
		expect((await itemDELETE(jsonReq("DELETE"), ctx("x"))).status).toBe(401);

		const chat = await chatPOST(
			jsonReq("POST", {
				conversationId: MISSING_UUID,
				providerId: "openrouter",
				modelId: FREE_MODEL,
				message: "hi",
			}),
		);
		expect(chat.status).toBe(401);
	});

	it("create returns 201 shape; get/list round-trip", async () => {
		const res = await createPOST(
			jsonReq("POST", {
				title: "Hello",
				providerId: "openrouter",
				modelId: FREE_MODEL,
			}),
		);
		expect(res.status).toBe(201);
		const row = (await res.json()) as Record<string, unknown>;
		expect(row.title).toBe("Hello");
		expect(row.providerId).toBe("openrouter");
		expect(row.modelId).toBe(FREE_MODEL);
		expect(row.userId).toBe(USER_A);
		expect(row.version).toBe(1);
		expect(typeof row.id).toBe("string");

		const got = await itemGET(jsonReq("GET"), ctx(row.id as string));
		expect(got.status).toBe(200);
		expect(((await got.json()) as Record<string, unknown>).id).toBe(row.id);

		const list = await listGET();
		expect(list.status).toBe(200);
		const listBody = (await list.json()) as { conversations: unknown[] };
		expect(listBody.conversations).toHaveLength(1);
	});

	it("bad body / unknown provider -> 400 invalid_request", async () => {
		expect((await createPOST(jsonReq("POST", {}))).status).toBe(400);
		expect((await createPOST(jsonReq("POST", { providerId: "openrouter" }))).status).toBe(400);

		const unknownProvider = await createPOST(
			jsonReq("POST", { providerId: "no-such-provider", modelId: FREE_MODEL }),
		);
		expect(unknownProvider.status).toBe(400);
		expect(await unknownProvider.json()).toEqual({ error: "invalid_request" });

		const longTitle = await createPOST(
			jsonReq("POST", {
				title: "x".repeat(201),
				providerId: "openrouter",
				modelId: FREE_MODEL,
			}),
		);
		expect(longTitle.status).toBe(400);

		// PATCH with no fields and with unknown provider.
		const createdRes = await createPOST(
			jsonReq("POST", { providerId: "openrouter", modelId: FREE_MODEL }),
		);
		const created = (await createdRes.json()) as { id: string };
		expect((await itemPATCH(jsonReq("PATCH", {}), ctx(created.id))).status).toBe(400);
		const badPatch = await itemPATCH(
			jsonReq("PATCH", { providerId: "no-such-provider" }),
			ctx(created.id),
		);
		expect(badPatch.status).toBe(400);
		expect(await badPatch.json()).toEqual({ error: "invalid_request" });
	});

	it("model-enable validation: disabled models -> 400 model_not_enabled", async () => {
		// Paid model while paidModelsEnabled is false (no settings row).
		const paid = await createPOST(
			jsonReq("POST", { providerId: "openrouter", modelId: PAID_MODEL }),
		);
		expect(paid.status).toBe(400);
		expect(await paid.json()).toEqual({ error: "model_not_enabled" });

		// Model id not in the registry for that provider.
		const unknownModel = await createPOST(
			jsonReq("POST", { providerId: "openrouter", modelId: "no/such-model" }),
		);
		expect(unknownModel.status).toBe(400);
		expect(await unknownModel.json()).toEqual({ error: "model_not_enabled" });

		// No provider key configured: even free models are not enabled.
		delete process.env.OPENROUTER_API_KEY;
		try {
			const noKey = await createPOST(
				jsonReq("POST", { providerId: "openrouter", modelId: FREE_MODEL }),
			);
			expect(noKey.status).toBe(400);
			expect(await noKey.json()).toEqual({ error: "model_not_enabled" });
		} finally {
			process.env.OPENROUTER_API_KEY = "fake-openrouter-key-for-test";
		}

		// Paid model enables once the settings row opts in.
		await pgdb.insert(schema.userSettings).values({
			id: USER_A,
			paidModelsEnabled: true,
			version: 1,
			createdAt: 1,
			updatedAt: 1,
		});
		const paidOk = await createPOST(
			jsonReq("POST", { providerId: "openrouter", modelId: PAID_MODEL }),
		);
		expect(paidOk.status).toBe(201);
	});

	it("PATCH validates the effective (providerId, modelId) pair", async () => {
		const createdRes = await createPOST(
			jsonReq("POST", { providerId: "openrouter", modelId: FREE_MODEL }),
		);
		const created = (await createdRes.json()) as { id: string };

		// Title-only patch: no model validation, succeeds.
		const titlePatch = await itemPATCH(
			jsonReq("PATCH", { title: "Renamed" }),
			ctx(created.id),
		);
		expect(titlePatch.status).toBe(200);

		// modelId-only patch to a disabled paid model -> 400.
		const badModel = await itemPATCH(
			jsonReq("PATCH", { modelId: PAID_MODEL }),
			ctx(created.id),
		);
		expect(badModel.status).toBe(400);
		expect(await badModel.json()).toEqual({ error: "model_not_enabled" });

		// providerId-only patch: (deepseek, existing free model) is not an
		// enabled registry pair -> 400.
		const badProvider = await itemPATCH(
			jsonReq("PATCH", { providerId: "deepseek" }),
			ctx(created.id),
		);
		expect(badProvider.status).toBe(400);
		expect(await badProvider.json()).toEqual({ error: "model_not_enabled" });
	});

	it("cross-user GET/PATCH/DELETE -> 404; owner DELETE tombstones", async () => {
		const createdRes = await createPOST(
			jsonReq("POST", { title: "Mine", providerId: "openrouter", modelId: FREE_MODEL }),
		);
		const created = (await createdRes.json()) as { id: string };

		mocks.requireUser.mockResolvedValue({ id: USER_B, email: "b@example.com" });
		expect((await itemGET(jsonReq("GET"), ctx(created.id))).status).toBe(404);
		expect(
			(await itemPATCH(jsonReq("PATCH", { title: "Hijack" }), ctx(created.id)))
				.status,
		).toBe(404);
		expect((await itemDELETE(jsonReq("DELETE"), ctx(created.id))).status).toBe(404);

		mocks.requireUser.mockResolvedValue({ id: USER_A, email: "a@example.com" });
		const stillThere = await itemGET(jsonReq("GET"), ctx(created.id));
		expect(stillThere.status).toBe(200);

		const del = await itemDELETE(jsonReq("DELETE"), ctx(created.id));
		expect(del.status).toBe(200);
		expect(await del.json()).toEqual({ id: created.id, version: 2 });
		expect((await itemGET(jsonReq("GET"), ctx(created.id))).status).toBe(404);
	});

	it("chat POST: bad body 400, disabled model 400 model_not_enabled, missing conversation 404", async () => {
		const badBody = await chatPOST(jsonReq("POST", { providerId: "openrouter" }));
		expect(badBody.status).toBe(400);
		expect(await badBody.json()).toEqual({ error: "invalid_request" });

		const unknownProvider = await chatPOST(
			jsonReq("POST", {
				conversationId: MISSING_UUID,
				providerId: "no-such-provider",
				modelId: FREE_MODEL,
				message: "hi",
			}),
		);
		expect(unknownProvider.status).toBe(400);
		expect(await unknownProvider.json()).toEqual({ error: "invalid_request" });

		const disabled = await chatPOST(
			jsonReq("POST", {
				conversationId: MISSING_UUID,
				providerId: "openrouter",
				modelId: PAID_MODEL,
				message: "hi",
			}),
		);
		expect(disabled.status).toBe(400);
		expect(await disabled.json()).toEqual({ error: "model_not_enabled" });

		// Enabled free model passes validation, then ownership check 404s —
		// no provider call happens on this path.
		const missing = await chatPOST(
			jsonReq("POST", {
				conversationId: MISSING_UUID,
				providerId: "openrouter",
				modelId: FREE_MODEL,
				message: "hi",
			}),
		);
		expect(missing.status).toBe(404);
		expect(await missing.json()).toEqual({ error: "not_found" });
	});

	it("chat assembler: settings + conversation system in hierarchy order; newest kept, oldest dropped over budget", async () => {
		const CONV = "11111111-2222-4333-8444-555555555555";
		await pgdb.insert(schema.userSettings).values({
			id: USER_A,
			theme: "system",
			customInstructions: "USER_RULES_MARKER",
			enterToSend: true,
			defaultProviderId: null,
			defaultModelId: null,
			paidModelsEnabled: false,
			version: 1,
			createdAt: 1,
			updatedAt: 1,
		});
		await pgdb.insert(schema.conversations).values({
			id: CONV,
			userId: USER_A,
			title: "Assembler",
			projectId: null,
			providerId: "openrouter",
			modelId: FREE_MODEL,
			systemInstruction: "CONV_RULES_MARKER",
			archivedAt: null,
			pinned: false,
			messageCount: 24,
			lastMessageAt: 1_700_000_100_000,
			version: 1,
			createdAt: 1_700_000_000_000,
			updatedAt: 1_700_000_100_000,
			deletedAt: null,
		});
		// 24 history messages x 20k chars (~5k tokens each) > the
		// 0.75*131072 budget, so oldest must drop while newest survives.
		const history = Array.from({ length: 24 }, (_, i) => ({
			id: `hist-${i}`,
			userId: USER_A,
			conversationId: CONV,
			role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
			blocks: [
				{
					type: "text" as const,
					text:
						(i === 0 ? "OLDEST_MARKER " : `history-${i} `) +
						"x".repeat(20_000),
				},
			],
			version: 1,
			createdAt: 1_700_000_000_000 + i * 1000,
			updatedAt: 1_700_000_000_000 + i * 1000,
			deletedAt: null,
		}));
		await pgdb.insert(schema.messages).values(history);

		const res = await chatPOST(
			jsonReq("POST", {
				conversationId: CONV,
				providerId: "openrouter",
				modelId: FREE_MODEL,
				message: "hello assembler newest",
			}),
		);
		expect(res.status).toBe(200);
		await res.text();

		expect(mocks.capturedChatRequests).toHaveLength(1);
		const req = mocks.capturedChatRequests[0]!;
		const system = req.messages[0];
		expect(system?.role).toBe("system");
		const content = system?.content ?? "";
		const iApp = content.indexOf("You are HIMAL AI");
		const iUser = content.indexOf("USER_RULES_MARKER");
		const iConv = content.indexOf("CONV_RULES_MARKER");
		expect(iApp).toBeGreaterThanOrEqual(0);
		expect(iUser).toBeGreaterThan(iApp);
		expect(iConv).toBeGreaterThan(iUser);

		const joined = req.messages.map((m) => m.content).join("\n");
		expect(joined).toContain("hello assembler newest");
		expect(joined).not.toContain("OLDEST_MARKER");
	});
});
