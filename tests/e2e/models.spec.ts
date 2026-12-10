import { expect, test, type Page } from "@playwright/test";

/**
 * Task 9 e2e: real stores + selector against a scripted fake server
 * (chat.spec.ts harness pattern). Mocks get-session, /api/models,
 * /api/conversations (POST creates conv-new; DELETE removes), sync
 * push/pull (mutable fake server), and /api/chat (SSE capture).
 *
 * The POST mock echoes the requested provider but seeds modelId
 * "seed-model" (not in the registry), so picking the one enabled free
 * model in the selector is a genuinely different id, and the captured
 * /api/chat body must carry the chosen free model.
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

function makeConversation(overrides: Partial<Row> = {}): Row {
	return {
		id: "conv-1",
		userId: "u1",
		title: "Sample conversation",
		projectId: null,
		providerId: "openrouter",
		modelId: "seed-model",
		systemInstruction: null,
		archivedAt: null,
		pinned: false,
		messageCount: 0,
		lastMessageAt: null,
		version: 1,
		createdAt: 1,
		updatedAt: 2,
		deletedAt: null,
		...overrides,
	};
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
		{
			id: "deepseek",
			name: "DeepSeek",
			kind: "openai-compatible",
			configured: false,
		},
	],
	models: [
		{
			id: "openrouter/free-alpha",
			providerId: "openrouter",
			displayName: "Free Alpha",
			capabilities: { text: true, streaming: true, vision: true },
			contextWindow: 128000,
			isFree: true,
			enabled: true,
		},
		{
			id: "openrouter/paid-beta",
			providerId: "openrouter",
			displayName: "Paid Beta",
			capabilities: { text: true, toolCalling: true },
			contextWindow: 128000,
			isFree: false,
			enabled: false,
		},
		{
			id: "deepseek-chat",
			providerId: "deepseek",
			displayName: "DeepSeek Chat",
			capabilities: { text: true, reasoning: true },
			contextWindow: 64000,
			isFree: false,
			enabled: false,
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

interface ConversationPostBody {
	title?: string;
	providerId?: string;
	modelId?: string;
}

function sseBody(events: unknown[]): string {
	return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
}

async function setupMocks(
	page: Page,
	server: FakeServer,
): Promise<{
	chatBodies: ChatBody[];
	conversationPosts: ConversationPostBody[];
	deletedIds: string[];
}> {
	const chatBodies: ChatBody[] = [];
	const conversationPosts: ConversationPostBody[] = [];
	const deletedIds: string[] = [];
	let assistantCounter = 0;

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
				deletes?: { table: string; id: string; baseVersion: number }[];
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
			for (const del of body.deletes ?? []) {
				const target =
					del.table === "conversations"
						? server.conversations
						: del.table === "messages"
							? server.messages
							: null;
				if (target) {
					const idx = target.findIndex((r) => r.id === del.id);
					if (idx >= 0) target.splice(idx, 1);
				}
				applied.push({
					table: del.table,
					id: del.id,
					version: (del.baseVersion ?? 0) + 1,
				});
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

	// Single-conversation routes (item) first: distinct anchored regex.
	await page.route(/\/api\/conversations\/[^/?]+(\?.*)?$/, async (route) => {
		const url = new URL(route.request().url());
		const id = url.pathname.split("/").pop() ?? "";
		const method = route.request().method();
		if (method === "DELETE") {
			deletedIds.push(id);
			const idx = server.conversations.findIndex((c) => c.id === id);
			if (idx >= 0) server.conversations.splice(idx, 1);
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify({ id, version: 2 }),
			});
			return;
		}
		if (method === "PATCH") {
			let body: Row = {};
			try {
				body = JSON.parse(route.request().postData() ?? "{}") as Row;
			} catch {
				body = {};
			}
			const existing = server.conversations.find((c) => c.id === id);
			const updated: Row = {
				...(existing ?? makeConversation({ id })),
				...body,
				id,
				version: ((existing?.version as number) ?? 1) + 1,
				updatedAt: nextTs(server),
			};
			upsertRow(server.conversations, updated);
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify(updated),
			});
			return;
		}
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
			let body: ConversationPostBody = {};
			try {
				body = JSON.parse(
					route.request().postData() ?? "{}",
				) as ConversationPostBody;
			} catch {
				body = {};
			}
			conversationPosts.push(body);
			const ts = nextTs(server);
			const row = makeConversation({
				id: "conv-new",
				title: body.title ?? "New chat",
				providerId: body.providerId ?? "openrouter",
				modelId: "seed-model",
				createdAt: ts,
				updatedAt: ts,
			});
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
		const conversationId = body.conversationId ?? "conv-new";
		upsertRow(
			server.messages,
			makeMessage(server, {
				id: body.clientMessageId ?? `user-${chatBodies.length}`,
				conversationId,
				role: "user",
				blocks: [{ type: "text", text: body.message ?? "" }],
			}),
		);
		assistantCounter += 1;
		const assistantId = `a-${assistantCounter}`;
		upsertRow(
			server.messages,
			makeMessage(server, {
				id: assistantId,
				conversationId,
				role: "assistant",
				blocks: [{ type: "text", text: "Hello from model" }],
				modelUsed: {
					providerId: body.providerId ?? "openrouter",
					modelId: body.modelId ?? "seed-model",
				},
			}),
		);
		await route.fulfill({
			status: 200,
			contentType: "text/event-stream",
			body: sseBody([
				{ type: "text-delta", text: "Hello from model" },
				{
					type: "done",
					userMessageId: body.clientMessageId,
					assistantMessageId: assistantId,
					modelId: body.modelId,
				},
			]),
		});
	});

	return { chatBodies, conversationPosts, deletedIds };
}

test("Case A: New chat creates conv-new, selector picks free model, send captures chosen modelId", async ({
	page,
}) => {
	const server = makeFakeServer();
	const { chatBodies, conversationPosts } = await setupMocks(page, server);

	await page.goto("/");
	await page
		.getByRole("button", { name: /New chat/i })
		.first()
		.click();

	// Generous timeout: the first hit on /chat/[id] pays dev-server
	// route-compile latency, which can exceed the 5s default.
	await expect(page).toHaveURL(/\/chat\/conv-new$/, { timeout: 20_000 });
	await expect.poll(() => conversationPosts.length).toBe(1);
	expect(conversationPosts[0]?.providerId).toBe("openrouter");
	expect(conversationPosts[0]?.modelId).toBe("openrouter/free-alpha");

	// Selector mounts on the chat page; the seeded model is not in the
	// registry, so the trigger falls back to "Select model".
	const selectorTrigger = page.getByRole("button", { name: /Select model/ });
	await expect(selectorTrigger).toBeVisible();
	await selectorTrigger.click();

	await expect(page.getByText("Free Alpha")).toBeVisible();
	await expect(page.getByText("Free", { exact: true }).first()).toBeVisible();

	const paidRow = page.getByRole("button", { name: /Paid Beta/ });
	await expect(paidRow).toBeDisabled();
	await expect(paidRow).toContainText("Paid");

	const deepseekRow = page.getByRole("button", { name: /DeepSeek Chat/ });
	await expect(deepseekRow).toBeDisabled();
	await expect(deepseekRow).toContainText("Add API key");

	await page.getByRole("button", { name: /Free Alpha/ }).click();

	// Trigger label now reflects the conversation's chosen model.
	await expect(
		page.getByRole("button", { name: /Free Alpha/ }),
	).toBeVisible();

	const input = page.getByPlaceholder("Message HIMAL AI");
	await input.fill("hello chosen model");
	await input.press("Enter");

	await expect.poll(() => chatBodies.length).toBe(1);
	expect(chatBodies[0]?.modelId).toBe("openrouter/free-alpha");
	await expect(page.getByText("Hello from model")).toBeVisible();
});

test("Case B: delete seeded conversation via menu + confirm; reload keeps it gone", async ({
	page,
}, testInfo) => {
	const server = makeFakeServer();
	server.conversations = [makeConversation()];
	const { deletedIds } = await setupMocks(page, server);
	const isMobile = testInfo.project.name === "mobile-390";

	await page.goto("/");

	if (isMobile) {
		await page.getByRole("button", { name: "Open menu" }).tap();
	}
	await expect(page.getByText("Sample conversation")).toBeVisible();

	await page
		.getByRole("button", { name: /More actions for Sample conversation/ })
		.click();
	await page.getByRole("menuitem", { name: /Delete/ }).click();

	await expect(page.getByText("Delete this chat?")).toBeVisible();
	await page.getByRole("button", { name: "Delete", exact: true }).click();

	await expect.poll(() => deletedIds).toContain("conv-1");
	await expect(page.getByText("Sample conversation")).toHaveCount(0);

	await page.reload();
	if (isMobile) {
		await page.getByRole("button", { name: "Open menu" }).tap();
	}
	await expect(page.getByText("No conversations yet")).toBeVisible();
	await expect(page.getByText("Sample conversation")).toHaveCount(0);
});
