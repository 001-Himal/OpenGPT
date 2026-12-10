import "fake-indexeddb/auto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import * as schema from "../lib/server/db/schema";
import { applyPush, fetchPull } from "../lib/server/sync";
import { PushBodySchema } from "../lib/sync/protocol";
import { createSyncClient } from "../lib/sync/client";
import { HimalDb } from "../lib/database/db";
import type { Conversation, Message, Project, Settings } from "../types/index";

const USER_ID = "user-1";
const T0 = 1_700_000_000_000;

function makeProject(overrides: Partial<Project> = {}): Project {
	return {
		id: "proj-1",
		userId: USER_ID,
		name: "Himal",
		description: null,
		instructions: null,
		icon: null,
		color: null,
		version: 0,
		createdAt: T0,
		updatedAt: T0,
		deletedAt: null,
		...overrides,
	};
}

function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
	return {
		id: "conv-1",
		userId: USER_ID,
		title: "Hello Himal",
		projectId: "proj-1",
		providerId: "openrouter",
		modelId: "meta-llama/llama-3.3-70b-instruct:free",
		systemInstruction: null,
		archivedAt: null,
		pinned: false,
		messageCount: 1,
		lastMessageAt: T0 + 1000,
		version: 0,
		createdAt: T0,
		updatedAt: T0,
		deletedAt: null,
		...overrides,
	};
}

function makeMessage(overrides: Partial<Message> = {}): Message {
	return {
		id: "msg-1",
		userId: USER_ID,
		conversationId: "conv-1",
		role: "user",
		blocks: [{ type: "text", text: "hi" }],
		modelUsed: null,
		usage: null,
		editedFromId: null,
		attachments: null,
		version: 0,
		createdAt: T0,
		updatedAt: T0,
		deletedAt: null,
		...overrides,
	};
}

function makeSettings(overrides: Partial<Settings> = {}): Settings {
	return {
		id: USER_ID,
		theme: "dark",
		customInstructions: null,
		enterToSend: true,
		defaultProviderId: null,
		defaultModelId: null,
		paidModelsEnabled: false,
		version: 0,
		createdAt: T0,
		updatedAt: T0,
		deletedAt: null,
		...overrides,
	};
}

describe("sync engine (two fake devices + PGlite server core)", () => {
	let client: PGlite;
	let pgdb: ReturnType<typeof drizzle<typeof schema>>;
	const devices: HimalDb[] = [];

	beforeAll(async () => {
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
		await client.close();
	});

	beforeEach(async () => {
		await pgdb.delete(schema.messages);
		await pgdb.delete(schema.conversations);
		await pgdb.delete(schema.projects);
		await pgdb.delete(schema.userSettings);
	});

	afterEach(async () => {
		for (const device of devices.splice(0)) {
			try {
				await device.delete();
			} catch {
				// already closed
			}
		}
	});

	/** Fake fetch routing client calls straight to the server core (no HTTP). */
	function routeToCore(input: string, init?: RequestInit): Promise<Response> {
		const url = new URL(input, "http://sync.test");
		if (url.pathname === "/api/sync/push") {
			return (async () => {
				const parsed = PushBodySchema.safeParse(
					JSON.parse(String(init?.body ?? "{}")),
				);
				if (!parsed.success) {
					return Response.json({ error: "invalid_request" }, { status: 400 });
				}
				const result = await applyPush(pgdb, USER_ID, parsed.data as never);
				return Response.json(result);
			})();
		}
		if (url.pathname === "/api/sync/pull") {
			return (async () => {
				const since = Number(url.searchParams.get("since") ?? "0");
				const result = await fetchPull(pgdb, USER_ID, since);
				return Response.json(result);
			})();
		}
		return Promise.resolve(
			Response.json({ error: "not_found" }, { status: 404 }),
		);
	}

	function makeDevice(name: string) {
		const db = new HimalDb(name);
		devices.push(db);
		let online = true;
		const fetchFn = (async (input: string, init?: RequestInit) => {
			if (!online) throw new Error("offline");
			return routeToCore(input, init);
		}) as unknown as typeof fetch;
		const sync = createSyncClient({ db, fetchFn });
		return {
			db,
			sync,
			setOnline(value: boolean) {
				online = value;
			},
		};
	}

	async function enqueue(
		deviceDb: HimalDb,
		entity: "conversations" | "messages" | "projects" | "settings",
		entityId: string,
		op: "upsert" | "delete",
		payload: unknown,
		baseVersion?: number | null,
	): Promise<void> {
		await deviceDb.outbox.add({
			entity,
			entityId,
			op,
			payload,
			baseVersion: baseVersion ?? null,
			createdAt: Date.now(),
		});
	}

	it("(1) A creates project+conversation+message, flush => server v1; B pull sees all", async () => {
		const a = makeDevice("sync-device-a1");
		const b = makeDevice("sync-device-b1");

		const project = makeProject();
		const conv = makeConversation();
		const msg = makeMessage();
		await a.db.projects.put(project);
		await a.db.conversations.put(conv);
		await a.db.messages.put(msg);
		await enqueue(a.db, "projects", project.id, "upsert", project, 0);
		await enqueue(a.db, "conversations", conv.id, "upsert", conv, 0);
		await enqueue(a.db, "messages", msg.id, "upsert", msg, 0);

		const flushed = await a.sync.flushOutbox();
		expect(flushed.ok).toBe(true);
		if (flushed.ok) {
			expect(flushed.conflicts).toEqual([]);
			expect(flushed.applied).toHaveLength(3);
		}
		expect(await a.db.outbox.count()).toBe(0);

		const server = await fetchPull(pgdb, USER_ID, 0);
		expect(server.projects).toHaveLength(1);
		expect(server.projects[0]?.version).toBe(1);
		expect(server.conversations).toHaveLength(1);
		expect(server.conversations[0]?.version).toBe(1);
		expect(server.conversations[0]?.title).toBe("Hello Himal");
		expect(server.messages).toHaveLength(1);
		expect(server.messages[0]?.version).toBe(1);

		const pulled = await b.sync.pullNow();
		expect(pulled.ok).toBe(true);
		if (pulled.ok) {
			expect(pulled.projects).toBe(1);
			expect(pulled.conversations).toBe(1);
			expect(pulled.messages).toBe(1);
		}
		expect(await b.db.projects.get("proj-1")).toBeDefined();
		expect((await b.db.conversations.get("conv-1"))?.title).toBe("Hello Himal");
		expect(await b.db.messages.where("conversationId").equals("conv-1").toArray()).toHaveLength(1);
	});

	it("(2) CONFLICT: both modify same conversation at baseVersion=1; A wins, B cache overwritten", async () => {
		const a = makeDevice("sync-device-a2");
		const b = makeDevice("sync-device-b2");

		const conv = makeConversation({ projectId: null });
		await a.db.conversations.put(conv);
		await enqueue(a.db, "conversations", conv.id, "upsert", conv, 0);
		expect((await a.sync.flushOutbox()).ok).toBe(true);

		await b.sync.pullNow();
		const cachedB = await b.db.conversations.get("conv-1");
		expect(cachedB?.version).toBe(1);

		const aEdit = { ...conv, title: "A title", version: 1, updatedAt: T0 + 10 };
		const bEdit = { ...cachedB!, title: "B title", updatedAt: T0 + 20 };
		await a.db.conversations.put(aEdit);
		await b.db.conversations.put(bEdit);
		await enqueue(a.db, "conversations", "conv-1", "upsert", aEdit, 1);
		await enqueue(b.db, "conversations", "conv-1", "upsert", bEdit, 1);

		const flushA = await a.sync.flushOutbox();
		expect(flushA.ok).toBe(true);
		if (flushA.ok) {
			expect(flushA.applied).toEqual([
				{ table: "conversations", id: "conv-1", version: 2 },
			]);
			expect(flushA.conflicts).toEqual([]);
		}

		const flushB = await b.sync.flushOutbox();
		expect(flushB.ok).toBe(true);
		if (flushB.ok) {
			expect(flushB.applied).toEqual([]);
			expect(flushB.conflicts).toHaveLength(1);
			expect(flushB.conflicts[0]?.table).toBe("conversations");
			expect(flushB.conflicts[0]?.id).toBe("conv-1");
			expect(
				(flushB.conflicts[0]?.serverRow as Conversation | undefined)?.title,
			).toBe("A title");
		}
		expect(await b.db.outbox.count()).toBe(0);

		// Server wins: B's cached title is A's after flush (and stays after pull).
		expect((await b.db.conversations.get("conv-1"))?.title).toBe("A title");
		expect((await b.db.conversations.get("conv-1"))?.version).toBe(2);
		await b.sync.pullNow();
		expect((await b.db.conversations.get("conv-1"))?.title).toBe("A title");
	});

	it("(3) Tombstone: A deletes conversation, flush; B pull removes it from cache", async () => {
		const a = makeDevice("sync-device-a3");
		const b = makeDevice("sync-device-b3");

		const conv = makeConversation({ projectId: null });
		await a.db.conversations.put(conv);
		await enqueue(a.db, "conversations", conv.id, "upsert", conv, 0);
		expect((await a.sync.flushOutbox()).ok).toBe(true);
		await b.sync.pullNow();
		expect(await b.db.conversations.get("conv-1")).toBeDefined();

		await a.db.conversations.delete("conv-1");
		await enqueue(a.db, "conversations", "conv-1", "delete", { id: "conv-1", version: 1 }, 1);
		const flushed = await a.sync.flushOutbox();
		expect(flushed.ok).toBe(true);
		if (flushed.ok) {
			expect(flushed.applied).toEqual([
				{ table: "conversations", id: "conv-1", version: 2 },
			]);
		}

		const server = await fetchPull(pgdb, USER_ID, 0);
		expect(server.conversations).toHaveLength(1);
		expect(server.conversations[0]?.deletedAt).not.toBeNull();

		const pulled = await b.sync.pullNow();
		expect(pulled.ok).toBe(true);
		expect(await b.db.conversations.get("conv-1")).toBeUndefined();
	});

	it("(4) Offline: throwing fetch => ok:false, outbox intact; retry applies and clears", async () => {
		const a = makeDevice("sync-device-a4");
		const conv = makeConversation({ projectId: null });
		await a.db.conversations.put(conv);
		await enqueue(a.db, "conversations", conv.id, "upsert", conv, 0);

		a.setOnline(false);
		const failed = await a.sync.flushOutbox();
		expect(failed.ok).toBe(false);
		expect(await a.db.outbox.count()).toBe(1);
		expect((await fetchPull(pgdb, USER_ID, 0)).conversations).toEqual([]);

		a.setOnline(true);
		const retried = await a.sync.flushOutbox();
		expect(retried.ok).toBe(true);
		expect(await a.db.outbox.count()).toBe(0);
		expect((await fetchPull(pgdb, USER_ID, 0)).conversations).toHaveLength(1);
	});

	it("(5) Role validation: message role 'bogus' rejected by protocol schema", () => {
		const body = {
			upserts: {
				messages: [{ ...makeMessage(), role: "bogus" }],
			},
			deletes: [],
		};
		expect(PushBodySchema.safeParse(body).success).toBe(false);
	});

	it("(6) Pull since filter: no-change second pull returns empty arrays / zero counts", async () => {
		const a = makeDevice("sync-device-a6");
		const b = makeDevice("sync-device-b6");

		const conv = makeConversation({ projectId: null });
		await a.db.conversations.put(conv);
		await enqueue(a.db, "conversations", conv.id, "upsert", conv, 0);
		expect((await a.sync.flushOutbox()).ok).toBe(true);

		const first = await b.sync.pullNow();
		expect(first.ok).toBe(true);
		if (first.ok) expect(first.conversations).toBe(1);

		const second = await b.sync.pullNow();
		expect(second.ok).toBe(true);
		if (second.ok) {
			expect(second.conversations).toBe(0);
			expect(second.messages).toBe(0);
			expect(second.projects).toBe(0);
			expect(second.settings).toBe(0);
		}

		const lastPulledAt = (await b.db.meta.get("lastPulledAt"))?.value;
		const direct = await fetchPull(pgdb, USER_ID, Number(lastPulledAt ?? 0));
		expect(direct.conversations).toEqual([]);
		expect(direct.messages).toEqual([]);
		expect(direct.projects).toEqual([]);
		expect(direct.settings).toBeNull();
	});

	it("(7) Settings sync: A upserts settings, B pull receives them; second pull settings=0", async () => {
		const a = makeDevice("sync-device-a7");
		const b = makeDevice("sync-device-b7");

		const settings = makeSettings();
		await a.db.settings.put(settings);
		await enqueue(a.db, "settings", USER_ID, "upsert", settings, 0);
		const flushed = await a.sync.flushOutbox();
		expect(flushed.ok).toBe(true);
		if (flushed.ok) {
			expect(flushed.applied).toEqual([{ table: "settings", id: USER_ID, version: 1 }]);
		}

		const pulled = await b.sync.pullNow();
		expect(pulled.ok).toBe(true);
		if (pulled.ok) expect(pulled.settings).toBe(1);
		expect((await b.db.settings.get(USER_ID))?.theme).toBe("dark");

		const second = await b.sync.pullNow();
		expect(second.ok).toBe(true);
		if (second.ok) expect(second.settings).toBe(0);
	});
});
