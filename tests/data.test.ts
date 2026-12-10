import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import * as schema from "../lib/server/db/schema";
import {
	exportUserData,
	importUserData,
	wipeUserData,
} from "../lib/server/data";
import { buildExportBundle } from "../lib/data/export-import";

const USER_A = "user-a";
const USER_B = "user-b";
const T0 = 1_700_000_000_000;

describe("server data core (export/import/wipe over PGlite)", () => {
	let client: PGlite;
	let pgdb: ReturnType<typeof drizzle<typeof schema>>;

	beforeAll(async () => {
		client = new PGlite();
		pgdb = drizzle(client, { schema });
		await migrate(pgdb, { migrationsFolder: "./drizzle" });
		await pgdb.insert(schema.user).values([
			{ id: USER_A, name: "A", email: "a@example.com" },
			{ id: USER_B, name: "B", email: "b@example.com" },
		]);
	}, 30_000);

	afterAll(async () => {
		await client.close();
	});

	beforeEach(async () => {
		await pgdb.delete(schema.memorySources);
		await pgdb.delete(schema.attachments);
		await pgdb.delete(schema.messages);
		await pgdb.delete(schema.memories);
		await pgdb.delete(schema.conversations);
		await pgdb.delete(schema.projects);
		await pgdb.delete(schema.userSettings);
		await pgdb.delete(schema.providerConfigs);
	});

	async function seedUserA(): Promise<void> {
		await pgdb.insert(schema.projects).values({
			id: "proj-a",
			userId: USER_A,
			name: "Project A",
			version: 1,
			createdAt: T0,
			updatedAt: T0,
			deletedAt: null,
		});
		await pgdb.insert(schema.conversations).values({
			id: "conv-a",
			userId: USER_A,
			title: "Conv A",
			projectId: "proj-a",
			providerId: "openrouter",
			modelId: "model-a",
			pinned: false,
			messageCount: 1,
			version: 1,
			createdAt: T0,
			updatedAt: T0 + 1000,
			deletedAt: null,
		});
		await pgdb.insert(schema.conversations).values({
			id: "conv-a-dead",
			userId: USER_A,
			title: "Deleted conv A",
			projectId: null,
			providerId: "openrouter",
			modelId: "model-a",
			pinned: false,
			messageCount: 0,
			version: 2,
			createdAt: T0,
			updatedAt: T0 + 5000,
			deletedAt: T0 + 5000,
		});
		await pgdb.insert(schema.messages).values({
			id: "msg-a",
			userId: USER_A,
			conversationId: "conv-a",
			role: "user",
			blocks: [{ type: "text", text: "hi from A" }],
			version: 1,
			createdAt: T0 + 1000,
			updatedAt: T0 + 1000,
			deletedAt: null,
		});
		await pgdb.insert(schema.messages).values({
			id: "msg-a-dead",
			userId: USER_A,
			conversationId: "conv-a",
			role: "assistant",
			blocks: [{ type: "text", text: "deleted reply" }],
			version: 2,
			createdAt: T0 + 2000,
			updatedAt: T0 + 6000,
			deletedAt: T0 + 6000,
		});
		await pgdb.insert(schema.memories).values({
			id: "mem-a",
			userId: USER_A,
			layer: "profile",
			kind: "preference",
			subject: "tea",
			content: "likes tea",
			version: 1,
			createdAt: T0,
			updatedAt: T0,
			deletedAt: null,
		});
		await pgdb.insert(schema.memorySources).values({
			id: "memsrc-a",
			userId: USER_A,
			memoryId: "mem-a",
			conversationId: "conv-a",
			messageId: "msg-a",
			excerpt: "hi from A",
			version: 1,
			createdAt: T0,
			updatedAt: T0,
			deletedAt: null,
		});
		await pgdb.insert(schema.attachments).values({
			id: "att-a",
			userId: USER_A,
			conversationId: "conv-a",
			messageId: "msg-a",
			name: "note.txt",
			mimeType: "text/plain",
			sizeBytes: 12,
			kind: "text",
			version: 1,
			createdAt: T0,
			updatedAt: T0,
			deletedAt: null,
		});
		await pgdb.insert(schema.userSettings).values({
			id: USER_A,
			theme: "dark",
			customInstructions: "be brief",
			enterToSend: true,
			defaultProviderId: null,
			defaultModelId: null,
			paidModelsEnabled: false,
			version: 1,
			createdAt: T0,
			updatedAt: T0,
			deletedAt: null,
		});
		await pgdb.insert(schema.providerConfigs).values({
			id: "pcfg-a",
			userId: USER_A,
			kind: "openai-compatible",
			name: "OpenRouter",
			version: 1,
			createdAt: T0,
			updatedAt: T0,
			deletedAt: null,
		});
	}

	async function seedUserB(): Promise<void> {
		await pgdb.insert(schema.conversations).values({
			id: "conv-b",
			userId: USER_B,
			title: "Conv B",
			projectId: null,
			providerId: "openrouter",
			modelId: "model-b",
			pinned: false,
			messageCount: 0,
			version: 1,
			createdAt: T0,
			updatedAt: T0,
			deletedAt: null,
		});
		await pgdb.insert(schema.userSettings).values({
			id: USER_B,
			theme: "light",
			customInstructions: null,
			enterToSend: false,
			defaultProviderId: null,
			defaultModelId: null,
			paidModelsEnabled: false,
			version: 1,
			createdAt: T0,
			updatedAt: T0,
			deletedAt: null,
		});
	}

	it("exportUserData returns only the caller's live rows (tombstones and other user excluded)", async () => {
		await seedUserA();
		await seedUserB();

		const bundle = await exportUserData(pgdb, USER_A);

		expect(bundle.version).toBe(1);
		expect(typeof bundle.exportedAt).toBe("string");
		expect(bundle.data.conversations.map((c) => c.id)).toEqual(["conv-a"]);
		expect(bundle.data.messages.map((m) => m.id)).toEqual(["msg-a"]);
		expect(bundle.data.projects.map((p) => p.id)).toEqual(["proj-a"]);
		expect(bundle.data.settings?.id).toBe(USER_A);
		expect(bundle.data.settings?.theme).toBe("dark");
		expect(bundle.data.memories.map((m) => m.id)).toEqual(["mem-a"]);
		expect(bundle.data.attachments.map((a) => a.id)).toEqual(["att-a"]);
		// Tombstones never exported.
		expect(
			bundle.data.conversations.some((c) => c.id === "conv-a-dead"),
		).toBe(false);
		expect(bundle.data.messages.some((m) => m.id === "msg-a-dead")).toBe(
			false,
		);
	});

	it("importUserData into other user: counts, dedupe on re-import, refs intact, settings forced to importer", async () => {
		await seedUserA();
		await seedUserB();
		const bundle = await exportUserData(pgdb, USER_A);

		// Free the exported ids (as if the source account wiped its data),
		// then import the bundle under user B.
		await wipeUserData(pgdb, USER_A);

		const first = await importUserData(pgdb, USER_B, bundle);
		// 1 project + 1 conversation + 1 message; settings upsert uncounted.
		expect(first).toEqual({ imported: 3, skipped: 0 });

		const importedConv = (
			await pgdb
				.select()
				.from(schema.conversations)
				.where(eq(schema.conversations.id, "conv-a"))
		)[0];
		expect(importedConv?.userId).toBe(USER_B);
		expect(importedConv?.version).toBe(1);
		expect(importedConv?.createdAt).toBe(T0);
		expect(importedConv?.projectId).toBe("proj-a");

		const importedMsg = (
			await pgdb
				.select()
				.from(schema.messages)
				.where(eq(schema.messages.id, "msg-a"))
		)[0];
		expect(importedMsg?.userId).toBe(USER_B);
		// Reference preserved from the bundle.
		expect(importedMsg?.conversationId).toBe("conv-a");

		const importedProj = (
			await pgdb
				.select()
				.from(schema.projects)
				.where(eq(schema.projects.id, "proj-a"))
		)[0];
		expect(importedProj?.userId).toBe(USER_B);

		// Settings upserted under the importer (id forced to session user),
		// overwriting B's previous theme.
		const bSettings = (
			await pgdb
				.select()
				.from(schema.userSettings)
				.where(eq(schema.userSettings.id, USER_B))
		)[0];
		expect(bSettings?.theme).toBe("dark");
		expect(bSettings?.customInstructions).toBe("be brief");
		// Settings update also bumps updatedAt past the preserved value.
		expect(bSettings?.updatedAt).toBeGreaterThan(T0);

		// B's own pre-existing conversation untouched.
		const bConv = (
			await pgdb
				.select()
				.from(schema.conversations)
				.where(eq(schema.conversations.id, "conv-b"))
		)[0];
		expect(bConv?.userId).toBe(USER_B);
		expect(bConv?.title).toBe("Conv B");

		// Re-import same bundle: everything already present => all skipped.
		const second = await importUserData(pgdb, USER_B, bundle);
		expect(second).toEqual({ imported: 0, skipped: 3 });
	});

	it("wipeUserData deletes caller's rows in all tables, other user untouched, settings gone, auth kept", async () => {
		await seedUserA();
		await seedUserB();

		const counts = await wipeUserData(pgdb, USER_A);
		expect(counts.messages).toBeGreaterThanOrEqual(1);
		expect(counts.attachments).toBe(1);
		expect(counts.memorySources).toBe(1);
		expect(counts.memories).toBe(1);
		expect(counts.conversations).toBeGreaterThanOrEqual(1);
		expect(counts.projects).toBe(1);
		expect(counts.settings).toBe(1);
		expect(counts.providerConfigs).toBe(1);

		// A's app rows gone everywhere.
		expect(
			await pgdb
				.select()
				.from(schema.conversations)
				.where(eq(schema.conversations.userId, USER_A)),
		).toEqual([]);
		expect(
			await pgdb
				.select()
				.from(schema.messages)
				.where(eq(schema.messages.userId, USER_A)),
		).toEqual([]);
		expect(
			await pgdb
				.select()
				.from(schema.projects)
				.where(eq(schema.projects.userId, USER_A)),
		).toEqual([]);
		expect(
			await pgdb
				.select()
				.from(schema.memories)
				.where(eq(schema.memories.userId, USER_A)),
		).toEqual([]);
		expect(
			await pgdb
				.select()
				.from(schema.attachments)
				.where(eq(schema.attachments.userId, USER_A)),
		).toEqual([]);
		expect(
			await pgdb
				.select()
				.from(schema.userSettings)
				.where(eq(schema.userSettings.id, USER_A)),
		).toEqual([]);
		expect(
			await pgdb
				.select()
				.from(schema.providerConfigs)
				.where(eq(schema.providerConfigs.userId, USER_A)),
		).toEqual([]);

		// B untouched (conversation + settings remain).
		const bConvs = await pgdb
			.select()
			.from(schema.conversations)
			.where(eq(schema.conversations.userId, USER_B));
		expect(bConvs.map((c) => c.id)).toEqual(["conv-b"]);
		const bSettings = await pgdb
			.select()
			.from(schema.userSettings)
			.where(eq(schema.userSettings.id, USER_B));
		expect(bSettings).toHaveLength(1);

		// Auth rows kept.
		const users = await pgdb.select().from(schema.user);
		expect(users.map((u) => u.id).sort()).toEqual([USER_A, USER_B].sort());
	});

	it("importUserData accepts a hand-built bundle (fresh ids), preserves createdAt, bumps updatedAt to import time", async () => {
		const bundle = buildExportBundle(
			{
				projects: [
					{
						id: "proj-x",
						userId: USER_A,
						name: "X",
						description: null,
						instructions: null,
						icon: null,
						color: null,
						version: 5,
						createdAt: T0 + 7,
						updatedAt: T0 + 8,
						deletedAt: null,
					},
				],
				conversations: [
					{
						id: "conv-x",
						userId: USER_A,
						title: "X chat",
						projectId: "proj-x",
						providerId: "openrouter",
						modelId: "model-x",
						systemInstruction: null,
						archivedAt: null,
						pinned: true,
						messageCount: 1,
						lastMessageAt: T0 + 9,
						version: 3,
						createdAt: T0 + 7,
						updatedAt: T0 + 9,
						deletedAt: null,
					},
				],
				messages: [
					{
						id: "msg-x",
						userId: USER_A,
						conversationId: "conv-x",
						role: "assistant" as const,
						blocks: [{ type: "text" as const, text: "hey" }],
						modelUsed: null,
						usage: null,
						editedFromId: null,
						attachments: null,
						version: 2,
						createdAt: T0 + 9,
						updatedAt: T0 + 9,
						deletedAt: null,
					},
				],
				settings: null,
			},
			"2024-01-15T10:30:00.000Z",
		);

		const before = Date.now();
		const result = await importUserData(pgdb, USER_B, bundle);
		const after = Date.now();
		expect(result).toEqual({ imported: 3, skipped: 0 });

		const conv = (
			await pgdb
				.select()
				.from(schema.conversations)
				.where(eq(schema.conversations.id, "conv-x"))
		)[0];
		expect(conv?.userId).toBe(USER_B);
		expect(conv?.version).toBe(1);
		// createdAt preserved verbatim; updatedAt bumped to import time
		// (max(now, preserved)) so pull (updated_at > since) on every
		// device — importing or not — receives the imported rows.
		expect(conv?.createdAt).toBe(T0 + 7);
		expect(conv?.updatedAt).toBeGreaterThan(T0 + 9);
		expect(conv?.updatedAt).toBeGreaterThanOrEqual(before);
		expect(conv?.updatedAt).toBeLessThanOrEqual(after);

		const proj = (
			await pgdb
				.select()
				.from(schema.projects)
				.where(eq(schema.projects.id, "proj-x"))
		)[0];
		expect(proj?.createdAt).toBe(T0 + 7);
		expect(proj?.updatedAt).toBeGreaterThanOrEqual(before);
		expect(proj?.updatedAt).toBeLessThanOrEqual(after);

		const msg = (
			await pgdb
				.select()
				.from(schema.messages)
				.where(eq(schema.messages.id, "msg-x"))
		)[0];
		expect(msg?.conversationId).toBe("conv-x");
		expect(msg?.createdAt).toBe(T0 + 9);
		expect(msg?.updatedAt).toBeGreaterThanOrEqual(before);
		expect(msg?.updatedAt).toBeLessThanOrEqual(after);
	});

	it("import rejects a conversation referencing another user's project and rolls back", async () => {
		await seedUserA(); // proj-a is owned by A
		const bundle = buildExportBundle(
			{
				projects: [
					{
						id: "proj-craft",
						userId: USER_B,
						name: "Craft",
						description: null,
						instructions: null,
						icon: null,
						color: null,
						version: 1,
						createdAt: T0,
						updatedAt: T0,
						deletedAt: null,
					},
				],
				conversations: [
					{
						id: "conv-craft",
						userId: USER_B,
						title: "Crafted",
						projectId: "proj-a",
						providerId: "openrouter",
						modelId: "model-x",
						systemInstruction: null,
						archivedAt: null,
						pinned: false,
						messageCount: 0,
						lastMessageAt: null,
						version: 1,
						createdAt: T0,
						updatedAt: T0,
						deletedAt: null,
					},
				],
				messages: [],
				settings: null,
			},
			"2024-01-15T10:30:00.000Z",
		);

		await expect(importUserData(pgdb, USER_B, bundle)).rejects.toThrow(
			/not owned by the importer/,
		);
		// Whole import rolled back: even the bundle's valid project is gone.
		expect(
			await pgdb
				.select()
				.from(schema.projects)
				.where(eq(schema.projects.id, "proj-craft")),
		).toEqual([]);
		expect(
			await pgdb
				.select()
				.from(schema.conversations)
				.where(eq(schema.conversations.id, "conv-craft")),
		).toEqual([]);
	});

	it("import rejects a message referencing a conversation outside bundle+own rows and rolls back", async () => {
		await seedUserA(); // conv-a is owned by A
		const bundle = buildExportBundle(
			{
				conversations: [
					{
						id: "conv-craft-2",
						userId: USER_B,
						title: "Crafted 2",
						projectId: null,
						providerId: "openrouter",
						modelId: "model-x",
						systemInstruction: null,
						archivedAt: null,
						pinned: false,
						messageCount: 1,
						lastMessageAt: T0,
						version: 1,
						createdAt: T0,
						updatedAt: T0,
						deletedAt: null,
					},
				],
				messages: [
					{
						id: "msg-craft",
						userId: USER_B,
						conversationId: "conv-a",
						role: "user" as const,
						blocks: [{ type: "text" as const, text: "crafted" }],
						modelUsed: null,
						usage: null,
						editedFromId: null,
						attachments: null,
						version: 1,
						createdAt: T0,
						updatedAt: T0,
						deletedAt: null,
					},
				],
				settings: null,
			},
			"2024-01-15T10:30:00.000Z",
		);

		await expect(importUserData(pgdb, USER_B, bundle)).rejects.toThrow(
			/not owned by the importer/,
		);
		// Rolled back: neither the valid conversation nor the message landed.
		expect(
			await pgdb
				.select()
				.from(schema.conversations)
				.where(eq(schema.conversations.id, "conv-craft-2")),
		).toEqual([]);
		expect(
			await pgdb
				.select()
				.from(schema.messages)
				.where(eq(schema.messages.id, "msg-craft")),
		).toEqual([]);
		// Victim's conversation untouched.
		const victim = (
			await pgdb
				.select()
				.from(schema.conversations)
				.where(eq(schema.conversations.id, "conv-a"))
		)[0];
		expect(victim?.userId).toBe(USER_A);
	});
});
