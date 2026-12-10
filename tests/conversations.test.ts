import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { and, eq } from "drizzle-orm";
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
} from "vitest";

import * as schema from "../lib/server/db/schema";
import {
	CreateConversationSchema,
	PatchConversationSchema,
	createConversation,
	deleteConversation,
	getConversation,
	listConversations,
	patchConversation,
} from "../lib/server/conversations";
import { touchConversationCounters } from "../lib/server/usage";

/**
 * Conversation server core (Task 9 brief): PGlite-backed, owner-scoped.
 * Covers create/get/list, cross-user nulls, patch version/timestamps,
 * tombstone delete, and the touchConversationCounters drive-by.
 */

const USER_A = "user-a";
const USER_B = "user-b";
const T0 = 1_700_000_000_000;

describe("conversations core (PGlite)", () => {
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
		await pgdb.delete(schema.messages);
		await pgdb.delete(schema.conversations);
		await pgdb.delete(schema.projects);
	});

	it("create -> get/list scoped; defaults title/version/counters", async () => {
		const created = await createConversation(pgdb, USER_A, {
			title: "Hello",
			providerId: "openrouter",
			modelId: "free-alpha",
		});
		expect(created.id).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
		);
		expect(created.userId).toBe(USER_A);
		expect(created.title).toBe("Hello");
		expect(created.version).toBe(1);
		expect(created.messageCount).toBe(0);
		expect(created.lastMessageAt).toBe(created.createdAt);
		expect(created.createdAt).toBe(created.updatedAt);
		expect(created.deletedAt).toBeNull();
		expect(created.archivedAt).toBeNull();
		expect(created.pinned).toBe(false);
		expect(created.projectId).toBeNull();

		const fetched = await getConversation(pgdb, USER_A, created.id);
		expect(fetched).toEqual(created);

		const listA = await listConversations(pgdb, USER_A);
		expect(listA.map((c) => c.id)).toEqual([created.id]);

		const listB = await listConversations(pgdb, USER_B);
		expect(listB).toEqual([]);

		const withDefaultTitle = await createConversation(pgdb, USER_A, {
			providerId: "openrouter",
			modelId: "free-alpha",
		});
		expect(withDefaultTitle.title).toBe("New chat");
	});

	it("list orders by lastMessageAt desc (fallback updatedAt)", async () => {
		const older = await createConversation(pgdb, USER_A, {
			title: "Older last",
			providerId: "openrouter",
			modelId: "m",
		});
		const newer = await createConversation(pgdb, USER_A, {
			title: "Newer last",
			providerId: "openrouter",
			modelId: "m",
		});
		await pgdb
			.update(schema.conversations)
			.set({ lastMessageAt: older.createdAt + 5_000 })
			.where(eq(schema.conversations.id, older.id));
		await pgdb
			.update(schema.conversations)
			.set({ lastMessageAt: newer.createdAt + 50_000 })
			.where(eq(schema.conversations.id, newer.id));

		const list = await listConversations(pgdb, USER_A);
		expect(list.map((c) => c.id)).toEqual([newer.id, older.id]);
	});

	it("cross-user get/patch/delete of A's id all return null", async () => {
		const created = await createConversation(pgdb, USER_A, {
			title: "Mine",
			providerId: "openrouter",
			modelId: "m1",
		});

		expect(await getConversation(pgdb, USER_B, created.id)).toBeNull();
		expect(
			await patchConversation(pgdb, USER_B, created.id, { title: "Hijack" }),
		).toBeNull();
		expect(await deleteConversation(pgdb, USER_B, created.id)).toBeNull();

		const after = await getConversation(pgdb, USER_A, created.id);
		expect(after?.title).toBe("Mine");
		expect(after?.version).toBe(1);
		expect(after?.deletedAt).toBeNull();
	});

	it("patch applies provided fields, version++ and updatedAt advanced", async () => {
		const created = await createConversation(pgdb, USER_A, {
			title: "Before",
			providerId: "openrouter",
			modelId: "m1",
		});

		const patched = await patchConversation(pgdb, USER_A, created.id, {
			title: "After",
			modelId: "m2",
		});
		expect(patched).not.toBeNull();
		expect(patched?.title).toBe("After");
		expect(patched?.modelId).toBe("m2");
		expect(patched?.providerId).toBe("openrouter");
		expect(patched?.version).toBe(2);
		expect(patched!.updatedAt).toBeGreaterThan(created.updatedAt);

		const archived = await patchConversation(pgdb, USER_A, created.id, {
			archivedAt: T0 + 123,
			pinned: true,
		});
		expect(archived?.archivedAt).toBe(T0 + 123);
		expect(archived?.pinned).toBe(true);
		expect(archived?.version).toBe(3);

		const unarchived = await patchConversation(pgdb, USER_A, created.id, {
			archivedAt: null,
		});
		expect(unarchived?.archivedAt).toBeNull();
		expect(unarchived?.version).toBe(4);

		expect(
			await patchConversation(
				pgdb,
				USER_A,
				"00000000-0000-4000-8000-000000000000",
				{ title: "Nope" },
			),
		).toBeNull();
	});

	it("delete tombstones: get null, list excludes, DB row deleted_at set version 2", async () => {
		const created = await createConversation(pgdb, USER_A, {
			title: "To delete",
			providerId: "openrouter",
			modelId: "m1",
		});

		const result = await deleteConversation(pgdb, USER_A, created.id);
		expect(result).toEqual({ id: created.id, version: 2 });

		expect(await getConversation(pgdb, USER_A, created.id)).toBeNull();
		expect(
			(await listConversations(pgdb, USER_A)).map((c) => c.id),
		).not.toContain(created.id);

		const rows = await pgdb
			.select()
			.from(schema.conversations)
			.where(
				and(
					eq(schema.conversations.id, created.id),
					eq(schema.conversations.userId, USER_A),
				),
			);
		expect(rows).toHaveLength(1);
		expect(rows[0]?.deletedAt).not.toBeNull();
		expect(rows[0]?.version).toBe(2);

		// Second delete on the tombstoned row is null (live-only).
		expect(await deleteConversation(pgdb, USER_A, created.id)).toBeNull();
	});

	it("delete cascades: live messages tombstoned in same call (version++/deleted_at set)", async () => {
		const created = await createConversation(pgdb, USER_A, {
			title: "Cascade",
			providerId: "openrouter",
			modelId: "m1",
		});
		await pgdb.insert(schema.messages).values([
			{
				id: "msg-c1",
				userId: USER_A,
				conversationId: created.id,
				role: "user",
				blocks: [{ type: "text", text: "one" }],
				version: 1,
				createdAt: T0 + 1,
				updatedAt: T0 + 1,
				deletedAt: null,
			},
			{
				id: "msg-c2",
				userId: USER_A,
				conversationId: created.id,
				role: "assistant",
				blocks: [{ type: "text", text: "two" }],
				version: 3,
				createdAt: T0 + 2,
				updatedAt: T0 + 2,
				deletedAt: null,
			},
		]);

		const result = await deleteConversation(pgdb, USER_A, created.id);
		expect(result).toEqual({ id: created.id, version: 2 });

		const rows = await pgdb
			.select()
			.from(schema.messages)
			.where(eq(schema.messages.conversationId, created.id));
		expect(rows).toHaveLength(2);
		for (const row of rows) {
			expect(row.deletedAt).not.toBeNull();
			expect(row.updatedAt).toBe(row.deletedAt);
		}
		expect(rows.find((r) => r.id === "msg-c1")?.version).toBe(2);
		expect(rows.find((r) => r.id === "msg-c2")?.version).toBe(4);
	});

	it("touchConversationCounters recomputes count + lastMessageAt (scoped, live only)", async () => {
		const conv = await createConversation(pgdb, USER_A, {
			title: "Counters",
			providerId: "openrouter",
			modelId: "m1",
		});

		const insertMessage = async (
			id: string,
			userId: string,
			createdAt: number,
			deletedAt: number | null = null,
		) => {
			await pgdb.insert(schema.messages).values({
				id,
				userId,
				conversationId: conv.id,
				role: "user",
				blocks: [{ type: "text", text: id }],
				modelUsed: null,
				usage: null,
				editedFromId: null,
				attachments: null,
				version: 1,
				createdAt,
				updatedAt: createdAt,
				deletedAt,
			});
		};

		await insertMessage("msg-1", USER_A, T0 + 100);
		await insertMessage("msg-2", USER_A, T0 + 200);
		// Tombstoned message (latest) must not count.
		await insertMessage("msg-3", USER_A, T0 + 300, T0 + 300);
		// Another user's message in the same conversation must not count.
		await insertMessage("msg-4", USER_B, T0 + 400);

		await touchConversationCounters(pgdb, USER_A, conv.id);

		const after = await getConversation(pgdb, USER_A, conv.id);
		expect(after?.messageCount).toBe(2);
		expect(after?.lastMessageAt).toBe(T0 + 200);

		// Cross-user touch is a no-op for A's conversation.
		await insertMessage("msg-5", USER_A, T0 + 500);
		await touchConversationCounters(pgdb, USER_B, conv.id);
		const afterB = await getConversation(pgdb, USER_A, conv.id);
		expect(afterB?.messageCount).toBe(2);
		expect(afterB?.lastMessageAt).toBe(T0 + 200);

		await touchConversationCounters(pgdb, USER_A, conv.id);
		const afterAgain = await getConversation(pgdb, USER_A, conv.id);
		expect(afterAgain?.messageCount).toBe(3);
		expect(afterAgain?.lastMessageAt).toBe(T0 + 500);
	});

	it("touchConversationCounters does not change version and updatedAt is monotonic (Task 11)", async () => {
		const conv = await createConversation(pgdb, USER_A, {
			title: "Monotonic",
			providerId: "openrouter",
			modelId: "m1",
		});
		const before = await getConversation(pgdb, USER_A, conv.id);
		expect(before).not.toBeNull();

		await touchConversationCounters(pgdb, USER_A, conv.id);
		const afterTouch = await getConversation(pgdb, USER_A, conv.id);
		// CAS decision locked: counters are server-derived, version untouched.
		expect(afterTouch?.version).toBe(before!.version);
		expect(afterTouch!.updatedAt).toBeGreaterThanOrEqual(before!.updatedAt);

		// Seed updated_at ahead of the wall clock (worst case of the brief's
		// same-ms double-touch: updated_at >= now at touch time) with a
		// distinctive version; touch must still strictly advance updatedAt
		// (greatest(now, updated_at + 1)) and leave version alone. Seeding
		// exactly Date.now() would be flaky as a regression lock (the
		// PGlite roundtrip usually crosses a ms boundary), so seed ahead.
		const seeded = Date.now() + 5_000;
		await pgdb
			.update(schema.conversations)
			.set({ updatedAt: seeded, version: 7 })
			.where(eq(schema.conversations.id, conv.id));

		await touchConversationCounters(pgdb, USER_A, conv.id);
		const after1 = await getConversation(pgdb, USER_A, conv.id);
		expect(after1!.updatedAt).toBeGreaterThan(seeded);
		expect(after1?.version).toBe(7);

		await touchConversationCounters(pgdb, USER_A, conv.id);
		const after2 = await getConversation(pgdb, USER_A, conv.id);
		expect(after2!.updatedAt).toBeGreaterThan(after1!.updatedAt);
		expect(after2?.version).toBe(7);
	});

	it("Zod schemas exported from core validate create/patch shapes", () => {
		expect(
			CreateConversationSchema.safeParse({
				providerId: "openrouter",
				modelId: "free-alpha",
			}).success,
		).toBe(true);
		expect(
			CreateConversationSchema.safeParse({
				providerId: "openrouter",
				modelId: "free-alpha",
				title: "x".repeat(201),
			}).success,
		).toBe(false);
		expect(
			CreateConversationSchema.safeParse({ providerId: "openrouter" }).success,
		).toBe(false);
		expect(
			PatchConversationSchema.safeParse({ title: "new" }).success,
		).toBe(true);
		expect(PatchConversationSchema.safeParse({}).success).toBe(false);
		expect(
			PatchConversationSchema.safeParse({ archivedAt: null }).success,
		).toBe(true);
	});
});
