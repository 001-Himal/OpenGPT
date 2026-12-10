import { expect, test, type Page } from "@playwright/test";

/**
 * Task 8 chat e2e: real stores + Dexie cache against a scripted fake server.
 * Mocks get-session (Task 7 shell.spec pattern), sync push (applied echo)
 * and pull (mutable fake server), and /api/chat (SSE text-deltas + done).
 * The /api/chat mock appends user (id = clientMessageId, replace-by-id) and
 * assistant rows to the fake server so the post-stream pull returns them —
 * exactly-once: one user bubble after send.
 */

const CONVERSATION = {
	id: "conv-1",
	userId: "u1",
	title: "Sample conversation",
	projectId: null,
	providerId: "opencode",
	modelId: "big-pickle",
	systemInstruction: null,
	archivedAt: null,
	pinned: false,
	messageCount: 0,
	lastMessageAt: null,
	version: 1,
	createdAt: 1,
	updatedAt: 2,
	deletedAt: null,
};

type Row = Record<string, unknown>;

interface FakeServer {
	conversations: Row[];
	messages: Row[];
	seq: number;
}

function makeFakeServer(): FakeServer {
	return { conversations: [CONVERSATION], messages: [], seq: 1000 };
}

function nextTs(server: FakeServer): number {
	server.seq += 1;
	return server.seq;
}

/** Replace-by-id upsert (regenerate re-sends the same clientMessageId). */
function upsertRow(rows: Row[], row: Row): void {
	const idx = rows.findIndex((r) => r.id === row.id);
	if (idx >= 0) rows[idx] = row;
	else rows.push(row);
}

function makeMessage(
	server: FakeServer,
	overrides: {
		id: string;
		role: "user" | "assistant";
		blocks: unknown[];
		createdAt?: number;
		modelUsed?: unknown;
	},
): Row {
	const ts = overrides.createdAt ?? nextTs(server);
	return {
		id: overrides.id,
		userId: "u1",
		conversationId: "conv-1",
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

interface ChatBody {
	conversationId?: string;
	providerId?: string;
	modelId?: string;
	message?: string;
	clientMessageId?: string;
}

type ChatMode = "success" | "rate_limited";

function sseBody(events: unknown[]): string {
	return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
}

async function setupChatMocks(
	page: Page,
	server: FakeServer,
	getMode: () => ChatMode,
): Promise<{
	chatBodies: ChatBody[];
	pushBodies: Array<{
		upserts?: { messages?: Array<{ id?: string }> };
		deletes?: unknown[];
	}>;
	setNetworkDown: (down: boolean) => void;
}> {
	const chatBodies: ChatBody[] = [];
	const pushBodies: Array<{
		upserts?: { messages?: Array<{ id?: string }> };
		deletes?: unknown[];
	}> = [];
	// Issue 4 reconnect test: while down, every API route aborts (fetch
	// rejects like a lost network) without recording a server hit.
	let networkDown = false;
	const setNetworkDown = (down: boolean) => {
		networkDown = down;
	};
	let assistantCounter = 0;
	// NB: spaced `| --- | --- |` delimiters — micromark's gfm-table rejects
	// the unspaced `|---|---|` form (verified empirically; real models emit
	// spaced delimiters). See task-8-report.md.
	const deltas = [
		"Hello **world**",
		"\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n",
		"\n\n```python\nprint('hi')\n```",
	];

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

	await page.route("**/api/sync/push*", async (route) => {
		if (networkDown) {
			await route.abort("failed");
			return;
		}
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
			pushBodies.push(body);
			const store = (
				table: "conversations" | "messages" | "projects",
				rows: Row[] | undefined,
			) => {
				for (const row of rows ?? []) {
					const version =
						(typeof row.baseVersion === "number" ? row.baseVersion : 0) + 1;
					const { baseVersion: _ignored, ...stored } = row;
					const target =
						table === "conversations"
							? server.conversations
							: table === "messages"
								? server.messages
								: [];
					if (table !== "projects") {
						upsertRow(target, { ...stored, version });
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
		if (networkDown) {
			await route.abort("failed");
			return;
		}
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

	await page.route("**/api/chat", async (route) => {
		if (networkDown) {
			await route.abort("failed");
			return;
		}
		let body: ChatBody = {};
		try {
			body = JSON.parse(route.request().postData() ?? "{}") as ChatBody;
		} catch {
			body = {};
		}
		chatBodies.push(body);

		// The route persists the user row (id = clientMessageId) up front;
		// replace-by-id keeps regenerate exactly-once.
		const existingUser = server.messages.find(
			(m) => m.id === body.clientMessageId,
		);
		const userTs =
			typeof existingUser?.createdAt === "number"
				? existingUser.createdAt
				: nextTs(server);
		upsertRow(
			server.messages,
			makeMessage(server, {
				id: body.clientMessageId ?? `user-${chatBodies.length}`,
				role: "user",
				blocks: [{ type: "text", text: body.message ?? "" }],
				createdAt: userTs,
			}),
		);

		if (getMode() === "rate_limited") {
			await route.fulfill({
				status: 200,
				contentType: "text/event-stream",
				body: sseBody([
					{ type: "error", code: "rate_limited", message: "Rate limited" },
				]),
			});
			return;
		}

		assistantCounter += 1;
		const assistantId = `a-${assistantCounter}`;
		upsertRow(
			server.messages,
			makeMessage(server, {
				id: assistantId,
				role: "assistant",
				blocks: [{ type: "text", text: deltas.join("") }],
				modelUsed: {
					providerId: body.providerId ?? "opencode",
					modelId: body.modelId ?? "big-pickle",
				},
			}),
		);

		await route.fulfill({
			status: 200,
			contentType: "text/event-stream",
			body: sseBody([
				...deltas.map((text) => ({ type: "text-delta", text })),
				{
					type: "done",
					userMessageId: body.clientMessageId,
					assistantMessageId: assistantId,
					modelId: body.modelId,
				},
			]),
		});
	});

	return { chatBodies, pushBodies, setNetworkDown };
}

test("send renders markdown, table and code; regenerate reuses clientMessageId", async ({
	page,
}) => {
	const server = makeFakeServer();
	const { chatBodies } = await setupChatMocks(page, server, () => "success");
	await page.goto("/chat/conv-1");

	await expect(
		page.getByRole("heading", { name: "How can I help?" }),
	).toBeVisible();

	const prompt = "Show me a table and code";
	const input = page.getByPlaceholder("Message HIMAL AI");
	await input.fill(prompt);
	await input.press("Enter");

	// Exactly one user bubble (optimistic row replaced by pulled server row).
	await expect(page.getByText(prompt)).toBeVisible();
	await expect.poll(() => chatBodies.length).toBe(1);

	// Assistant markdown: bold, table cells, fenced code with python label.
	await expect(
		page.locator("strong", { hasText: "world" }),
	).toBeVisible();
	await expect(
		page.getByRole("columnheader", { name: "A", exact: true }),
	).toBeVisible();
	await expect(
		page.getByRole("cell", { name: "1", exact: true }),
	).toBeVisible();
	const codeBlock = page.locator("[data-testid='code-block']");
	await expect(codeBlock).toBeVisible();
	await expect(codeBlock).toContainText("print");
	await expect(codeBlock.getByText("python", { exact: true })).toBeVisible();

	await expect(page.getByText(prompt)).toHaveCount(1);

	// Copy actions exist.
	await expect(
		page.getByRole("button", { name: /copy message/i }).first(),
	).toBeVisible();

	// Wait for streaming to finish before regenerating (final-state asserts).
	await expect(
		page.getByRole("button", { name: "Stop generating" }),
	).toBeHidden();

	await page
		.getByRole("button", { name: /regenerate/i })
		.first()
		.click();
	await expect.poll(() => chatBodies.length).toBe(2);
	expect(chatBodies[0].clientMessageId).toBeTruthy();
	expect(chatBodies[1].clientMessageId).toBe(chatBodies[0].clientMessageId);
	await expect(page.getByText(prompt)).toHaveCount(1);
});

test("mobile: wide table block scrolls inside wrapper, page never h-overflows", async (
	{ page },
	testInfo,
) => {
	test.skip(testInfo.project.name !== "mobile-390", "mobile only");
	const server = makeFakeServer();
	server.messages = [
		makeMessage(server, {
			id: "seed-wide",
			role: "assistant",
			createdAt: 10,
			blocks: [
				{
					type: "table",
					columns: [
						"AlphaAlphaAlpha",
						"BetaBetaBetaBeta",
						"GammaGammaGamma",
						"DeltaDeltaDelta",
						"EpsilonEpsilonE",
						"ZetaZetaZetaZeta",
					],
					rows: [
						[
							"aaaaaaaaaaaaaaaaaaaaaaaa",
							"bbbbbbbbbbbbbbbbbbbbbbbb",
							"cccccccccccccccccccccccc",
							"dddddddddddddddddddddddd",
							"eeeeeeeeeeeeeeeeeeeeeeee",
							"ffffffffffffffffffffffff",
						],
					],
				},
			],
		}),
	];
	await setupChatMocks(page, server, () => "success");
	await page.goto("/chat/conv-1");

	const wrapper = page.locator("[data-testid='table-scroll']");
	await expect(wrapper).toBeVisible();
	await expect(
		page.getByRole("columnheader", { name: "AlphaAlphaAlpha" }),
	).toBeVisible();

	const scrollable = await wrapper.evaluate(
		(el) => el.scrollWidth > el.clientWidth,
	);
	expect(scrollable).toBe(true);

	const noHorizontalOverflow = await page.evaluate(
		() =>
			document.documentElement.scrollWidth <= window.innerWidth + 1 &&
			document.body.scrollWidth <= window.innerWidth + 1,
	);
	expect(noHorizontalOverflow).toBe(true);
});

test("429 rate_limited: alert banner shows, composer stays usable, Stop gone", async ({
	page,
}) => {
	const server = makeFakeServer();
	await setupChatMocks(page, server, () => "rate_limited");
	await page.goto("/chat/conv-1");

	const input = page.getByPlaceholder("Message HIMAL AI");
	await input.fill("hello quota");
	await input.press("Enter");

	// Next's __next-route-announcer__ also carries role=alert; filter to ours.
	const alert = page
		.getByRole("alert")
		.filter({ hasText: "Free model quota reached" });
	await expect(alert).toBeVisible();
	await expect(alert).toContainText("Free model quota reached");

	await expect(
		page.getByRole("button", { name: "Stop generating" }),
	).toBeHidden();
	await expect(input).toBeEnabled();
	await input.fill("another try");
	await expect(input).toHaveValue("another try");

	// Dismiss hides the banner; sending again (still rate_limited) must
	// re-show it — identical errors are not permanently dismissed.
	await alert.getByRole("button", { name: "Dismiss" }).click();
	await expect(alert).toBeHidden();
	await input.press("Enter");
	await expect(alert).toBeVisible();
});

test("edit user message: Save re-sends with edited text", async ({ page }) => {
	const server = makeFakeServer();
	server.messages = [
		makeMessage(server, {
			id: "seed-user-1",
			role: "user",
			createdAt: 10,
			blocks: [{ type: "text", text: "hello" }],
		}),
	];
	const { chatBodies } = await setupChatMocks(page, server, () => "success");
	await page.goto("/chat/conv-1");

	await expect(page.getByText("hello", { exact: true })).toBeVisible();

	await page.getByRole("button", { name: /edit message/i }).first().click();

	const editBox = page.getByRole("textbox", { name: /edit message/i });
	await expect(editBox).toBeVisible();
	await expect(editBox).toHaveValue("hello");
	await editBox.fill("hello edited");
	await page.getByRole("button", { name: /^save$/i }).click();

	await expect.poll(() => chatBodies.length).toBe(1);
	expect(chatBodies[0].message).toBe("hello edited");
	await expect(page.getByText("hello edited")).toBeVisible();
});

test("malformed stored blocks render as text fallback without crashing the thread", async ({
	page,
}) => {
	const server = makeFakeServer();
	server.messages = [
		makeMessage(server, {
			id: "seed-malformed",
			role: "assistant",
			createdAt: 10,
			blocks: [
				{ type: "text", text: 42 },
				{ type: "code", language: "ts", code: { nested: true } },
				null,
				{ type: "table", columns: "not-an-array", rows: [] },
				{ type: "text", text: "still alive" },
			] as unknown[],
		}),
	];
	await setupChatMocks(page, server, () => "success");
	await page.goto("/chat/conv-1");

	// Thread renders (no crash) and the valid trailing text shows.
	await expect(page.getByText("still alive")).toBeVisible();
	await expect(page.getByText("How can I help?")).toBeHidden();
	const input = page.getByPlaceholder("Message HIMAL AI");
	await expect(input).toBeEnabled();
});

test("offline send queues (chip + note), online event flushes via push and clears queued state", async ({
	page,
}) => {
	const server = makeFakeServer();
	const { pushBodies, setNetworkDown } = await setupChatMocks(
		page,
		server,
		() => "success",
	);
	await page.goto("/chat/conv-1");
	await expect(
		page.getByRole("heading", { name: "How can I help?" }),
	).toBeVisible();

	// Simulate a lost network at the API boundary (chat + sync abort).
	setNetworkDown(true);
	const input = page.getByPlaceholder("Message HIMAL AI");
	await input.fill("queued while offline");
	await input.press("Enter");

	// Optimistic bubble stays, flagged Queued; composer note explains.
	await expect(page.getByText("queued while offline")).toBeVisible();
	await expect(page.getByTestId("queued-chip")).toBeVisible();
	await expect(page.getByTestId("queued-chip")).toHaveText("Queued");
	await expect(page.getByRole("status")).toContainText(
		"Queued — will send when online",
	);

	// Reconnect: restore routes and fire the window online event; the
	// AppShell listener must flush the outbox without any other action.
	setNetworkDown(false);
	await page.evaluate(() => window.dispatchEvent(new Event("online")));

	await expect.poll(() =>
		pushBodies.some((b) => (b.upserts?.messages?.length ?? 0) > 0),
	).toBe(true);
	await expect(page.getByTestId("queued-chip")).toBeHidden();
	await expect(page.getByRole("status")).toBeHidden();
});
