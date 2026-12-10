import { expect, test, type Page } from "@playwright/test";

/**
 * Task 11 cross-device proof (plan Step 4): two independent browser
 * contexts (separate Dexie/IndexedDB, like two devices) share ONE fake
 * server object in the test process backing the route mocks for both.
 * Context A signs in, creates a conversation (POST /api/conversations
 * mock) and sends a message (/api/chat mock appends user+assistant rows
 * to the shared server). Context B then opens /chat/{id} cold and must
 * see A's user and assistant messages via sync pull.
 *
 * Harness adapted from models.spec.ts / chat.spec.ts (same mock shapes).
 */

type Row = Record<string, unknown>;

interface FakeServer {
	conversations: Row[];
	messages: Row[];
	seq: number;
}

function makeFakeServer(): FakeServer {
	return { conversations: [], messages: [], seq: 1000 };
}

function nextTs(server: FakeServer): number {
	server.seq += 1;
	return server.seq;
}

function upsertRow(rows: Row[], row: Row): void {
	const idx = rows.findIndex((r) => r.id === row.id);
	if (idx >= 0) rows[idx] = row;
	else rows.push(row);
}

function makeMessage(
	server: FakeServer,
	overrides: {
		id: string;
		conversationId: string;
		role: "user" | "assistant";
		blocks: unknown[];
		modelUsed?: unknown;
	},
): Row {
	const ts = nextTs(server);
	return {
		id: overrides.id,
		userId: "u1",
		conversationId: overrides.conversationId,
		role: overrides.role,
		blocks: overrides.blocks,
		modelUsed: overrides.modelUsed ?? null,
		usage: null,
		editedFromId: null,
		attachments: null,
		version: 1,
		createdAt: ts,
		updatedAt: ts,
		deletedAt: null,
	};
}

const MODELS_BODY = {
	providers: [
		{
			id: "openrouter",
			name: "OpenRouter",
			kind: "openai-compatible",
			configured: true,
		},
	],
	models: [
		{
			id: "openrouter/free-alpha",
			providerId: "openrouter",
			displayName: "Free Alpha",
			capabilities: { text: true, streaming: true },
			contextWindow: 128000,
			isFree: true,
			enabled: true,
		},
	],
};

interface ChatBody {
	conversationId?: string;
	providerId?: string;
	modelId?: string;
	message?: string;
	clientMessageId?: string;
}

const ASSISTANT_TEXT = "Hello from device A model";
const USER_TEXT = "Greetings from device A";

function sseBody(events: unknown[]): string {
	return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
}

/** Install the full fake-server mock set on one page (both contexts). */
async function setupMocks(
	page: Page,
	server: FakeServer,
	chatBodies: ChatBody[],
): Promise<void> {
	await page.route("**/api/auth/get-session*", async (route) => {
		await route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({
				user: {
					id: "u1",
					email: "himal@example.com",
					name: "Himal",
					emailVerified: true,
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				},
				session: {
					id: "s1",
					userId: "u1",
					token: "test-token",
					expiresAt: new Date(Date.now() + 60_000).toISOString(),
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
					ipAddress: "127.0.0.1",
					userAgent: "playwright",
				},
			}),
		});
	});

	await page.route("**/api/models*", async (route) => {
		await route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify(MODELS_BODY),
		});
	});

	await page.route("**/api/sync/push*", async (route) => {
		let applied: { table: string; id: string; version: number }[] = [];
		try {
			const body = JSON.parse(route.request().postData() ?? "{}") as {
				upserts?: {
					conversations?: Row[];
					messages?: Row[];
					projects?: Row[];
					settings?: Row | null;
				};
			};
			const store = (
				table: "conversations" | "messages" | "projects",
				rows: Row[] | undefined,
			) => {
				for (const row of rows ?? []) {
					const version =
						(typeof row.baseVersion === "number" ? row.baseVersion : 0) + 1;
					const { baseVersion: _ignored, ...stored } = row;
					if (table === "conversations") {
						upsertRow(server.conversations, { ...stored, version });
					} else if (table === "messages") {
						upsertRow(server.messages, { ...stored, version });
					}
					applied.push({ table, id: String(row.id), version });
				}
			};
			store("conversations", body.upserts?.conversations);
			store("messages", body.upserts?.messages);
			store("projects", body.upserts?.projects);
			if (body.upserts?.settings) {
				const row = body.upserts.settings;
				const version =
					(typeof row.baseVersion === "number" ? row.baseVersion : 0) + 1;
				applied.push({ table: "settings", id: String(row.id), version });
			}
		} catch {
			applied = [];
		}
		await route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ applied, conflicts: [] }),
		});
	});

	await page.route("**/api/sync/pull*", async (route) => {
		await route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({
				conversations: server.conversations,
				messages: server.messages,
				projects: [],
				settings: null,
				serverTime: Date.now(),
			}),
		});
	});

	await page.route(/\/api\/conversations\/[^/?]+(\?.*)?$/, async (route) => {
		const url = new URL(route.request().url());
		const id = url.pathname.split("/").pop() ?? "";
		const existing = server.conversations.find((c) => c.id === id);
		await route.fulfill({
			status: existing ? 200 : 404,
			contentType: "application/json",
			body: JSON.stringify(existing ?? { error: "not_found" }),
		});
	});

	await page.route(/\/api\/conversations\/?(\?.*)?$/, async (route) => {
		const method = route.request().method();
		if (method === "POST") {
			let body: Row = {};
			try {
				body = JSON.parse(route.request().postData() ?? "{}") as Row;
			} catch {
				body = {};
			}
			const ts = nextTs(server);
			const row: Row = {
				id: "conv-xdevice",
				userId: "u1",
				title: (body.title as string) ?? "New chat",
				projectId: null,
				providerId: (body.providerId as string) ?? "openrouter",
				modelId: (body.modelId as string) ?? "openrouter/free-alpha",
				systemInstruction: null,
				archivedAt: null,
				pinned: false,
				messageCount: 0,
				lastMessageAt: ts,
				version: 1,
				createdAt: ts,
				updatedAt: ts,
				deletedAt: null,
			};
			upsertRow(server.conversations, row);
			await route.fulfill({
				status: 201,
				contentType: "application/json",
				body: JSON.stringify(row),
			});
			return;
		}
		await route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ conversations: server.conversations }),
		});
	});

	await page.route("**/api/chat", async (route) => {
		let body: ChatBody = {};
		try {
			body = JSON.parse(route.request().postData() ?? "{}") as ChatBody;
		} catch {
			body = {};
		}
		chatBodies.push(body);
		const conversationId = body.conversationId ?? "conv-xdevice";
		upsertRow(
			server.messages,
			makeMessage(server, {
				id: body.clientMessageId ?? `user-${chatBodies.length}`,
				conversationId,
				role: "user",
				blocks: [{ type: "text", text: body.message ?? "" }],
			}),
		);
		const assistantId = `a-xdevice-${chatBodies.length}`;
		upsertRow(
			server.messages,
			makeMessage(server, {
				id: assistantId,
				conversationId,
				role: "assistant",
				blocks: [{ type: "text", text: ASSISTANT_TEXT }],
				modelUsed: {
					providerId: body.providerId ?? "openrouter",
					modelId: body.modelId ?? "openrouter/free-alpha",
				},
			}),
		);
		await route.fulfill({
			status: 200,
			contentType: "text/event-stream",
			body: sseBody([
				{ type: "text-delta", text: ASSISTANT_TEXT },
				{
					type: "done",
					userMessageId: body.clientMessageId,
					assistantMessageId: assistantId,
					modelId: body.modelId,
				},
			]),
		});
	});
}

test("device B opens device A's conversation and sees both messages", async ({
	browser,
}) => {
	const server = makeFakeServer();
	const chatBodiesA: ChatBody[] = [];

	const contextA = await browser.newContext();
	const contextB = await browser.newContext();
	try {
		const pageA = await contextA.newPage();
		const pageB = await contextB.newPage();
		await setupMocks(pageA, server, chatBodiesA);
		await setupMocks(pageB, server, []);

		// Device A: create a conversation through the real UI flow, then send.
		await pageA.goto("/");
		await pageA
			.getByRole("button", { name: /New chat/i })
			.first()
			.click();
		await expect(pageA).toHaveURL(/\/chat\/conv-xdevice$/, {
			timeout: 20_000,
		});

		const inputA = pageA.getByPlaceholder("Message HIMAL AI");
		await inputA.fill(USER_TEXT);
		await inputA.press("Enter");

		await expect.poll(() => chatBodiesA.length).toBe(1);
		await expect(pageA.getByText(ASSISTANT_TEXT)).toBeVisible({
			timeout: 15_000,
		});
		// Shared fake server now holds A's conversation + both messages.
		expect(server.conversations.map((c) => c.id)).toContain("conv-xdevice");
		expect(server.messages).toHaveLength(2);

		// Device B (cold Dexie): open the same conversation directly.
		await pageB.goto("/chat/conv-xdevice");
		await expect(pageB.getByText(USER_TEXT)).toBeVisible({
			timeout: 20_000,
		});
		await expect(pageB.getByText(ASSISTANT_TEXT)).toBeVisible({
			timeout: 15_000,
		});
	} finally {
		await contextA.close();
		await contextB.close();
	}
});
