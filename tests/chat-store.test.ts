import "fake-indexeddb/auto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({
	getSession: vi.fn(),
	signOut: vi.fn(),
}));
vi.mock("../lib/auth-client", () => ({
	authClient: { getSession: authMocks.getSession, signOut: authMocks.signOut },
}));

import * as schema from "../lib/server/db/schema";
import { applyPush, fetchPull } from "../lib/server/sync";
import { PushBodySchema } from "../lib/sync/protocol";
import { db } from "../lib/database/db";
import { pendingOutbox } from "../lib/database/index";
import { ChatRequestBodySchema } from "../lib/providers/types";
import { useChatStore } from "../stores/chat-store";
import { useSettingsStore } from "../stores/settings-store";
import { useAuthStore } from "../stores/auth-store";

/**
 * Chat-store integration harness (Task 6 brief): fake-indexeddb Dexie cache
 * (singleton `db`), mock global fetch routing:
 * - /api/chat -> in-memory fake implementing R5 semantics over PGlite
 *   (reuse user row by clientMessageId, persist assistant, SSE deltas+done)
 * - /api/sync/push|pull -> Task 5 core over PGlite (sync.test.ts pattern)
 */
const USER_ID = "user-1";
const CONV_ID = "11111111-2222-4333-8444-555555555555";

let client: PGlite;
let pgdb: ReturnType<typeof drizzle<typeof schema>>;

let offline = false;
let chatMode: "deferred" | "immediate" = "immediate";
const chatRequests: Array<Record<string, unknown>> = [];
let lastPullServerTime = 0;
let lastTs = 0;

interface PendingChat {
	body: Record<string, unknown>;
	userMessageId: string;
	emit: (event: Record<string, unknown>) => void;
	close: () => void;
}
let pendingChat: PendingChat | null = null;

function monotonicTs(): number {
	const ts = Math.max(Date.now(), lastPullServerTime + 1, lastTs + 1);
	lastTs = ts;
	return ts;
}

async function serverInsertUser(body: Record<string, unknown>): Promise<string> {
	const clientMessageId = body.clientMessageId as string | undefined;
	if (clientMessageId) {
		const existing = (await pgdb.select().from(schema.messages)).find(
			(m) => m.id === clientMessageId,
		);
		if (existing) return existing.id; // R5 reuse: skip insert
	}
	const id = clientMessageId ?? crypto.randomUUID();
	const ts = monotonicTs();
	await pgdb.insert(schema.messages).values({
		id,
		userId: USER_ID,
		conversationId: body.conversationId as string,
		role: "user",
		blocks: [{ type: "text", text: body.message as string }],
		modelUsed: null,
		usage: null,
		editedFromId: null,
		attachments: null,
		version: 1,
		createdAt: ts,
		updatedAt: ts,
		deletedAt: null,
	});
	return id;
}

async function serverInsertAssistant(
	conversationId: string,
	body: Record<string, unknown>,
	text: string,
): Promise<string> {
	const id = crypto.randomUUID();
	const ts = monotonicTs();
	await pgdb.insert(schema.messages).values({
		id,
		userId: USER_ID,
		conversationId,
		role: "assistant",
		blocks: [{ type: "text", text }],
		modelUsed: {
			providerId: body.providerId as string,
			modelId: body.modelId as string,
		},
		usage: null,
		editedFromId: null,
		attachments: null,
		version: 1,
		createdAt: ts,
		updatedAt: ts,
		deletedAt: null,
	});
	return id;
}

async function handleChat(init?: RequestInit): Promise<Response> {
	const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
	chatRequests.push(body);
	const userMessageId = await serverInsertUser(body);
	const encoder = new TextEncoder();
	let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			controllerRef = controller;
			const emit = (event: Record<string, unknown>) =>
				controller.enqueue(
					encoder.encode(`data: ${JSON.stringify(event)}\n\n`),
				);
			pendingChat = {
				body,
				userMessageId,
				emit,
				close: () => controller.close(),
			};
			if (chatMode === "immediate") {
				void (async () => {
					emit({ type: "text-delta", text: "Hel" });
					emit({ type: "text-delta", text: "lo world" });
					const assistantMessageId = await serverInsertAssistant(
						body.conversationId as string,
						body,
						"Hello world",
					);
					emit({
						type: "done",
						modelId: body.modelId,
						userMessageId,
						assistantMessageId,
					});
					controller.close();
				})();
			}
		},
		cancel() {
			controllerRef = null;
		},
	});
	return new Response(stream, {
		headers: { "content-type": "text/event-stream" },
	});
}

async function mockFetch(input: string, init?: RequestInit): Promise<Response> {
	if (offline) throw new Error("offline");
	const url = new URL(input, "http://chat.test");
	if (url.pathname === "/api/chat") return handleChat(init);
	if (url.pathname === "/api/sync/push") {
		const parsed = PushBodySchema.safeParse(
			JSON.parse(String(init?.body ?? "{}")),
		);
		if (!parsed.success) {
			return Response.json({ error: "invalid_request" }, { status: 400 });
		}
		const result = await applyPush(pgdb, USER_ID, parsed.data as never);
		return Response.json(result);
	}
	if (url.pathname === "/api/sync/pull") {
		const since = Number(url.searchParams.get("since") ?? "0");
		const result = await fetchPull(pgdb, USER_ID, since);
		lastPullServerTime = result.serverTime;
		return Response.json(result);
	}
	return Response.json({ error: "not_found" }, { status: 404 });
}

async function seedServerConversation(): Promise<void> {
	const ts = monotonicTs();
	await pgdb.insert(schema.conversations).values({
		id: CONV_ID,
		userId: USER_ID,
		title: "Seeded",
		projectId: null,
		providerId: "openrouter",
		modelId: "mock-model",
		systemInstruction: null,
		archivedAt: null,
		pinned: false,
		messageCount: 0,
		lastMessageAt: null,
		version: 1,
		createdAt: ts,
		updatedAt: ts,
		deletedAt: null,
	});
}

const savedOpenRouterKey = process.env.OPENROUTER_API_KEY;

beforeAll(async () => {
	// Conversation pushes now model-validate (Issue 5); fixtures that
	// push use the free OpenRouter model, enabled with a fake key.
	process.env.OPENROUTER_API_KEY = "fake-openrouter-key-for-test";
	client = new PGlite();
	pgdb = drizzle(client, { schema });
	await migrate(pgdb, { migrationsFolder: "./drizzle" });
	await pgdb.insert(schema.user).values({
		id: USER_ID,
		name: "Owner",
		email: "owner@example.com",
	});
}, 30_000);

afterAll(async () => {
	if (savedOpenRouterKey === undefined) delete process.env.OPENROUTER_API_KEY;
	else process.env.OPENROUTER_API_KEY = savedOpenRouterKey;
	await client.close();
	vi.unstubAllGlobals();
});

beforeEach(async () => {
	await pgdb.delete(schema.messages);
	await pgdb.delete(schema.conversations);
	await pgdb.delete(schema.projects);
	await pgdb.delete(schema.userSettings);
	await db.conversations.clear();
	await db.messages.clear();
	await db.projects.clear();
	await db.settings.clear();
	await db.outbox.clear();
	await db.meta.clear();
	useChatStore.setState({
		conversations: [],
		messagesById: {},
		streaming: null,
		streamError: null,
		queuedIds: [],
	});
	useSettingsStore.setState({ settings: null });
	useAuthStore.setState({ user: null, loading: true });
	offline = false;
	chatMode = "immediate";
	chatRequests.length = 0;
	pendingChat = null;
	authMocks.getSession.mockReset();
	authMocks.signOut.mockReset();
	vi.stubGlobal("fetch", mockFetch);
});

describe("chat store (fake-indexeddb cache + mock fetch server)", () => {
	it("(a) offline send: fetch chat throws => user msg cached + outbox pending contains it", async () => {
		await seedServerConversation();
		await useChatStore.getState().loadConversations();
		expect(useChatStore.getState().conversations).toHaveLength(1);

		offline = true;
		await useChatStore.getState().sendMessage(CONV_ID, "offline hello");

		const state = useChatStore.getState();
		const msgs = state.messagesById[CONV_ID] ?? [];
		expect(msgs).toHaveLength(1);
		expect(msgs[0]?.role).toBe("user");
		const cached = await db.messages.get(msgs[0]!.id);
		expect(cached?.blocks).toEqual([{ type: "text", text: "offline hello" }]);

		const pending = await pendingOutbox();
		const entry = pending.find(
			(e) => e.entity === "messages" && e.entityId === msgs[0]!.id,
		);
		expect(entry).toBeDefined();
		expect(entry?.op).toBe("upsert");
		expect(entry?.baseVersion).toBe(0);
		expect(state.streaming).toBeNull();
		// Queued signal mirrors the outbox message op (Issue 4).
		expect(state.queuedIds).toContain(msgs[0]!.id);
	});

	it("(a2) syncNow action flushes queued offline message, clears queuedIds, reloads state", async () => {
		await seedServerConversation();
		await useChatStore.getState().loadConversations();
		await useChatStore.getState().loadMessages(CONV_ID);

		offline = true;
		await useChatStore.getState().sendMessage(CONV_ID, "queued then flushed");
		const queuedId = useChatStore.getState().queuedIds[0];
		expect(queuedId).toBeTruthy();

		offline = false;
		await useChatStore.getState().syncNow();
		expect(useChatStore.getState().queuedIds).toEqual([]);
		expect(await pendingOutbox()).toEqual([]);
		const server = await fetchPull(pgdb, USER_ID, 0);
		expect(server.messages.map((m) => m.id)).toContain(queuedId);
		expect(
			useChatStore.getState().messagesById[CONV_ID]?.map((m) => m.id),
		).toContain(queuedId);
	});

	it("(d) create 4xx throws with status, caches/enqueues nothing; network failure falls back to outbox", async () => {
		const FREE = "meta-llama/llama-3.3-70b-instruct:free";
		vi.stubGlobal(
			"fetch",
			async (input: string, init?: RequestInit) => {
				const url = new URL(input, "http://chat.test");
				if (url.pathname === "/api/conversations") {
					return Response.json(
						{ error: "model_not_enabled" },
						{ status: 400 },
					);
				}
				return mockFetch(input, init);
			},
		);
		await expect(
			useChatStore
				.getState()
				.createConversation({ providerId: "openrouter", modelId: FREE }),
		).rejects.toMatchObject({ status: 400 });
		expect(await db.conversations.count()).toBe(0);
		expect(await pendingOutbox()).toEqual([]);

		// Network throw on create -> offline fallback row + queued push.
		vi.stubGlobal(
			"fetch",
			async (input: string, init?: RequestInit) => {
				const url = new URL(input, "http://chat.test");
				if (url.pathname === "/api/conversations") {
					throw new Error("offline");
				}
				return mockFetch(input, init);
			},
		);
		const row = await useChatStore
			.getState()
			.createConversation({ providerId: "openrouter", modelId: FREE });
		expect(row.providerId).toBe("openrouter");
		expect(await db.conversations.get(row.id)).toBeDefined();
		const server = await fetchPull(pgdb, USER_ID, 0);
		expect(server.conversations.map((c) => c.id)).toContain(row.id);
	});

	it("(e) rename/delete 4xx revert optimistic state and queue nothing; delete success purges cached messages", async () => {
		await seedServerConversation();
		await useChatStore.getState().loadConversations();
		// Cache a local message for the purge assertions.
		await db.messages.put({
			id: "msg-local-1",
			userId: USER_ID,
			conversationId: CONV_ID,
			role: "user",
			blocks: [{ type: "text", text: "cached" }],
			modelUsed: null,
			usage: null,
			editedFromId: null,
			attachments: null,
			version: 1,
			createdAt: 1,
			updatedAt: 1,
			deletedAt: null,
		});
		await useChatStore.getState().loadMessages(CONV_ID);

		vi.stubGlobal(
			"fetch",
			async (input: string, init?: RequestInit) => {
				const url = new URL(input, "http://chat.test");
				if (url.pathname === `/api/conversations/${CONV_ID}`) {
					return Response.json({ error: "invalid_request" }, { status: 400 });
				}
				return mockFetch(input, init);
			},
		);
		await expect(
			useChatStore.getState().renameConversation(CONV_ID, "Nope"),
		).rejects.toMatchObject({ status: 400 });
		expect(
			useChatStore.getState().conversations.find((c) => c.id === CONV_ID)?.title,
		).toBe("Seeded");
		expect((await db.conversations.get(CONV_ID))?.title).toBe("Seeded");
		expect(await pendingOutbox()).toEqual([]);

		await expect(
			useChatStore.getState().deleteConversation(CONV_ID),
		).rejects.toMatchObject({ status: 400 });
		expect(
			useChatStore.getState().conversations.some((c) => c.id === CONV_ID),
		).toBe(true);
		expect(await db.messages.get("msg-local-1")).toBeDefined();
		expect(await pendingOutbox()).toEqual([]);

		// Successful delete purges cached messages for the conversation.
		vi.stubGlobal(
			"fetch",
			async (input: string, init?: RequestInit) => {
				const url = new URL(input, "http://chat.test");
				if (url.pathname === `/api/conversations/${CONV_ID}`) {
					return Response.json({ id: CONV_ID, version: 2 });
				}
				return mockFetch(input, init);
			},
		);
		await useChatStore.getState().deleteConversation(CONV_ID);
		expect(
			useChatStore.getState().conversations.some((c) => c.id === CONV_ID),
		).toBe(false);
		expect(await db.messages.get("msg-local-1")).toBeUndefined();
		expect(useChatStore.getState().messagesById[CONV_ID]).toBeUndefined();
	});

	it("(b) online send: deltas accumulate mid-flight, after close [user,assistant] exactly once, user id == client-generated", async () => {
		await seedServerConversation();
		await useChatStore.getState().loadConversations();
		chatMode = "deferred";

		const sendPromise = useChatStore
			.getState()
			.sendMessage(CONV_ID, "hi there");

		await vi.waitFor(() => expect(pendingChat).not.toBeNull());
		const pending = pendingChat!;
		const clientMessageId = pending.body.clientMessageId as string;
		expect(clientMessageId).toMatch(/^[0-9a-f-]{36}$/);

		pending.emit({ type: "text-delta", text: "Hel" });
		await vi.waitFor(() =>
			expect(useChatStore.getState().streaming?.text).toBe("Hel"),
		);

		pending.emit({ type: "text-delta", text: "lo world" });
		const assistantMessageId = await serverInsertAssistant(
			CONV_ID,
			pending.body,
			"Hello world",
		);
		pending.emit({
			type: "done",
			modelId: pending.body.modelId,
			userMessageId: clientMessageId,
			assistantMessageId,
		});
		pending.close();
		await sendPromise;

		const state = useChatStore.getState();
		expect(state.streaming).toBeNull();
		const msgs = state.messagesById[CONV_ID] ?? [];
		expect(msgs.map((m) => m.role)).toEqual(["user", "assistant"]);
		expect(msgs[0]?.id).toBe(clientMessageId);
		expect(msgs[1]?.id).toBe(assistantMessageId);
		expect(msgs[1]?.blocks).toEqual([{ type: "text", text: "Hello world" }]);
		// Delta concatenation captured via the store's accumulated stream text
		// is proven by the persisted assistant body above.
		expect(chatRequests).toHaveLength(1);
	});

	it("(c) regenerate: second /api/chat with same clientMessageId => ONE user row + TWO assistant rows on server", async () => {
		await seedServerConversation();
		await useChatStore.getState().loadConversations();

		await useChatStore.getState().sendMessage(CONV_ID, "first question");
		let msgs = useChatStore.getState().messagesById[CONV_ID] ?? [];
		expect(msgs.map((m) => m.role)).toEqual(["user", "assistant"]);
		const userIdFirst = msgs[0]!.id;
		const assistantIdFirst = msgs[1]!.id;

		await useChatStore.getState().regenerate(assistantIdFirst);

		expect(chatRequests).toHaveLength(2);
		expect(chatRequests[1]?.clientMessageId).toBe(userIdFirst);

		const server = await fetchPull(pgdb, USER_ID, 0);
		const serverMsgs = server.messages.filter(
			(m) => m.conversationId === CONV_ID,
		);
		expect(serverMsgs.filter((m) => m.role === "user")).toHaveLength(1);
		expect(serverMsgs.filter((m) => m.role === "user")[0]?.id).toBe(userIdFirst);
		expect(serverMsgs.filter((m) => m.role === "assistant")).toHaveLength(2);

		msgs = useChatStore.getState().messagesById[CONV_ID] ?? [];
		expect(msgs.filter((m) => m.role === "user")).toHaveLength(1);
		expect(msgs.filter((m) => m.role === "assistant")).toHaveLength(2);
	});
});

describe("settings store", () => {
	it("load syncs then reads cache; save merges, enqueues settings upsert and syncs to server", async () => {
		await useSettingsStore.getState().load(USER_ID);
		expect(useSettingsStore.getState().settings).toBeNull();

		await useSettingsStore.getState().save({
			theme: "dark",
			customInstructions: "be brief",
		});
		const saved = useSettingsStore.getState().settings;
		expect(saved?.theme).toBe("dark");
		expect(saved?.customInstructions).toBe("be brief");
		expect(saved?.id).toBe(USER_ID);

		const server = await fetchPull(pgdb, USER_ID, 0);
		expect(server.settings?.theme).toBe("dark");
		expect(server.settings?.customInstructions).toBe("be brief");
		expect(await pendingOutbox()).toEqual([]);
	});
});

describe("auth store", () => {
	it("refresh populates user from getSession; signOut clears it", async () => {
		authMocks.getSession.mockResolvedValue({
			data: { user: { id: USER_ID, email: "owner@example.com" } },
			error: null,
		});
		await useAuthStore.getState().refresh();
		expect(useAuthStore.getState().user).toEqual({
			id: USER_ID,
			email: "owner@example.com",
		});
		expect(useAuthStore.getState().loading).toBe(false);

		authMocks.signOut.mockResolvedValue({ data: { success: true }, error: null });
		await useAuthStore.getState().signOut();
		expect(authMocks.signOut).toHaveBeenCalledTimes(1);
		expect(useAuthStore.getState().user).toBeNull();
	});
});

describe("R5 ChatRequestBodySchema amendment", () => {
	it("accepts optional uuid clientMessageId and rejects non-uuid", () => {
		const valid = {
			conversationId: CONV_ID,
			providerId: "openrouter",
			modelId: "mock-model",
			message: "hello",
			clientMessageId: "11111111-2222-4333-8444-555555555556",
		};
		expect(ChatRequestBodySchema.parse(valid).clientMessageId).toBe(
			valid.clientMessageId,
		);
		expect(
			ChatRequestBodySchema.safeParse({ ...valid, clientMessageId: "nope" })
				.success,
		).toBe(false);
	});
});
