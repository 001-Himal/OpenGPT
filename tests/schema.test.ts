import "fake-indexeddb/auto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import * as schema from "../lib/server/db/schema";
import { parseBlocks } from "../lib/blocks";
import type { Conversation, Message } from "../types/index";
import { db } from "../lib/database/db";
import {
	cacheConversation,
	cacheMessage,
	clearOutbox,
	deleteCachedConversation,
	enqueueOutbox,
	getCachedConversation,
	getMeta,
	listCachedConversations,
	listCachedMessages,
	pendingOutbox,
	setMeta,
} from "../lib/database/index";

const NOW = 1_700_000_000_000;

function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
	return {
		id: "conv-1",
		userId: "user-a",
		title: "Hello Himal",
		projectId: null,
		providerId: "openrouter",
		modelId: "meta-llama/llama-3.3-70b-instruct:free",
		systemInstruction: null,
		archivedAt: null,
		pinned: false,
		messageCount: 1,
		lastMessageAt: NOW + 1000,
		version: 1,
		createdAt: NOW,
		updatedAt: NOW + 1000,
		deletedAt: null,
		...overrides,
	};
}

function makeMessage(overrides: Partial<Message> = {}): Message {
	return {
		id: "msg-1",
		userId: "user-a",
		conversationId: "conv-1",
		role: "user",
		blocks: [{ type: "text", text: "hi" }],
		modelUsed: null,
		usage: null,
		editedFromId: null,
		attachments: null,
		version: 1,
		createdAt: NOW,
		updatedAt: NOW,
		deletedAt: null,
		...overrides,
	};
}

describe("server schema on PGlite", () => {
	let client: PGlite;
	let pgdb: ReturnType<typeof drizzle<typeof schema>>;

	beforeAll(async () => {
		client = new PGlite();
		pgdb = drizzle(client, { schema });
		await migrate(pgdb, { migrationsFolder: "./drizzle" });
	}, 30_000);

	afterAll(async () => {
		await client.close();
	});

	it("migrate creates all auth + app tables", async () => {
		const result = await client.query<{ table_name: string }>(
			"select table_name from information_schema.tables where table_schema = 'public' order by table_name",
		);
		const tables = result.rows.map((r) => r.table_name);
		expect(tables).toEqual(
			expect.arrayContaining([
				"user",
				"session",
				"account",
				"verification",
				"conversations",
				"messages",
				"projects",
				"memories",
				"memory_sources",
				"attachments",
				"user_settings",
				"provider_configs",
			]),
		);
	});

	it("owner-scopes conversations: user B query returns none of A's rows", async () => {
		await pgdb.insert(schema.user).values([
			{ id: "user-a", name: "A", email: "a@example.com" },
			{ id: "user-b", name: "B", email: "b@example.com" },
		]);

		const conv = makeConversation();
		await pgdb.insert(schema.conversations).values({
			id: conv.id,
			userId: conv.userId,
			title: conv.title,
			projectId: conv.projectId,
			providerId: conv.providerId,
			modelId: conv.modelId,
			systemInstruction: conv.systemInstruction,
			archivedAt: conv.archivedAt,
			pinned: conv.pinned,
			messageCount: conv.messageCount,
			lastMessageAt: conv.lastMessageAt,
			createdAt: conv.createdAt,
			updatedAt: conv.updatedAt,
			deletedAt: conv.deletedAt,
		});

		const forA = await pgdb
			.select()
			.from(schema.conversations)
			.where(eq(schema.conversations.userId, "user-a"));
		const forB = await pgdb
			.select()
			.from(schema.conversations)
			.where(eq(schema.conversations.userId, "user-b"));

		expect(forA).toHaveLength(1);
		expect(forA[0]?.title).toBe("Hello Himal");
		expect(forA[0]?.version).toBe(1);
		expect(forA[0]?.pinned).toBe(false);
		expect(forB).toEqual([]);
	});
});

describe("parseBlocks", () => {
	it("invalid/unknown input falls back to a single text block, never throws", () => {
		expect(parseBlocks({ type: "script" })).toEqual([
			{ type: "text", text: "[object Object]" },
		]);
		expect(parseBlocks(null)).toEqual([{ type: "text", text: "" }]);
		expect(parseBlocks(undefined)).toEqual([{ type: "text", text: "" }]);
		expect(parseBlocks("plain string")).toEqual([
			{ type: "text", text: "plain string" },
		]);
	});

	it("valid markdown/code/table blocks pass through", () => {
		expect(
			parseBlocks([
				{ type: "markdown", markdown: "# Title\n\nSome **bold** text" },
				{ type: "code", language: "ts", code: "const x = 1;", filename: "x.ts" },
				{
					type: "table",
					columns: ["Name", "Qty"],
					rows: [["apples", "3"]],
					caption: "Fruit",
				},
			]),
		).toEqual([
			{ type: "markdown", markdown: "# Title\n\nSome **bold** text" },
			{ type: "code", language: "ts", code: "const x = 1;", filename: "x.ts" },
			{
				type: "table",
				columns: ["Name", "Qty"],
				rows: [["apples", "3"]],
				caption: "Fruit",
			},
		]);

		expect(parseBlocks({ type: "text", text: "single" })).toEqual([
			{ type: "text", text: "single" },
		]);
	});

	it("reserved block types are schema-validated (all 8 variants, exact)", () => {
		expect(
			parseBlocks([
				{
					type: "chart",
					chartType: "bar",
					data: [{ label: "a", value: 1 }],
					options: { title: "T" },
				},
				{
					type: "image",
					src: "https://example.com/x.png",
					alt: "Alt text",
					caption: "Caption",
				},
				{ type: "file", fileId: "file-1", name: "doc.pdf" },
				{
					type: "interactive",
					component: "counter",
					props: { initial: 0 },
				},
				{ type: "openuI", lang: 'formText "x" submit :: "Go"' },
				{
					type: "citation",
					url: "https://example.com",
					title: "Ex",
					snippet: "A snippet",
				},
				{ type: "tool_call", tool: "search", args: { q: "hi" }, callId: "c1" },
				{ type: "tool_result", tool: "search", callId: "c1", result: [1, 2], ok: true },
			]),
		).toEqual([
			{
				type: "chart",
				chartType: "bar",
				data: [{ label: "a", value: 1 }],
				options: { title: "T" },
			},
			{
				type: "image",
				src: "https://example.com/x.png",
				alt: "Alt text",
				caption: "Caption",
			},
			{ type: "file", fileId: "file-1", name: "doc.pdf" },
			{
				type: "interactive",
				component: "counter",
				props: { initial: 0 },
			},
			{ type: "openuI", lang: 'formText "x" submit :: "Go"' },
			{
				type: "citation",
				url: "https://example.com",
				title: "Ex",
				snippet: "A snippet",
			},
			{ type: "tool_call", tool: "search", args: { q: "hi" }, callId: "c1" },
			{ type: "tool_result", tool: "search", callId: "c1", result: [1, 2], ok: true },
		]);
	});
});

describe("Dexie cache repos (fake-indexeddb)", () => {
	beforeEach(async () => {
		await db.delete();
		await db.open();
	});

	it("cacheConversation -> list -> get -> delete", async () => {
		const row = makeConversation();
		await cacheConversation(row);

		expect(await listCachedConversations()).toEqual([row]);
		expect(await getCachedConversation("conv-1")).toEqual(row);
		expect(await getCachedConversation("missing")).toBeUndefined();

		await deleteCachedConversation("conv-1");
		expect(await listCachedConversations()).toEqual([]);
		expect(await getCachedConversation("conv-1")).toBeUndefined();
	});

	it("cacheMessage -> listCachedMessages scoped by conversation, createdAt order", async () => {
		await cacheMessage(makeMessage({ id: "msg-2", createdAt: NOW + 2000, updatedAt: NOW + 2000 }));
		await cacheMessage(makeMessage());
		await cacheMessage(
			makeMessage({ id: "msg-other", conversationId: "conv-2", createdAt: NOW + 500, updatedAt: NOW + 500 }),
		);

		const list = await listCachedMessages("conv-1");
		expect(list.map((m) => m.id)).toEqual(["msg-1", "msg-2"]);
		expect(await listCachedMessages("nope")).toEqual([]);
	});

	it("enqueueOutbox -> pendingOutbox -> clearOutbox", async () => {
		const seq = await enqueueOutbox({
			entity: "conversations",
			entityId: "conv-1",
			op: "upsert",
			payload: makeConversation(),
		});
		expect(typeof seq).toBe("number");

		const pending = await pendingOutbox();
		expect(pending).toHaveLength(1);
		expect(pending[0]?.entity).toBe("conversations");
		expect(pending[0]?.entityId).toBe("conv-1");
		expect(pending[0]?.payload).toEqual(makeConversation());
		expect(typeof pending[0]?.createdAt).toBe("number");

		await clearOutbox([seq]);
		expect(await pendingOutbox()).toEqual([]);
	});

	it("getMeta/setMeta round-trip (incl. lastPulledAt)", async () => {
		expect(await getMeta("lastPulledAt")).toBeUndefined();
		await setMeta("lastPulledAt", NOW);
		expect(await getMeta("lastPulledAt")).toBe(NOW);
		await setMeta("lastPulledAt", NOW + 5000);
		expect(await getMeta("lastPulledAt")).toBe(NOW + 5000);
	});
});
