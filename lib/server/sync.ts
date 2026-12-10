import { and, eq, gt, isNull } from "drizzle-orm";

import { listAllModels } from "../providers/index";
import type { DbLike } from "./db/index";
import {
	conversations,
	messages,
	projects,
	userSettings,
} from "./db/schema";
import {
	conversationToClient,
	messageToClient,
	projectToClient,
	settingsToClient,
	type AppliedEntry,
	type ClientConversationPush,
	type ClientMessagePush,
	type ClientProjectPush,
	type ClientSettingsPush,
	type ConflictEntry,
	type PushBody,
	type PushResult,
	type PullResponse,
} from "../sync/protocol";

/**
 * Sync server core (Task 5 brief, normative) — `applyPush` / `fetchPull`
 * over any `DbLike` (AppDb or PGlite in tests). Route handlers are thin
 * wrappers (requireUser -> Zod parse -> core -> JSON); the core takes
 * `userId` ONLY from the session caller and ignores any client userId.
 *
 * Apply rules:
 * - Row absent (for this user) -> insert version=1, user_id=session user,
 *   created_at = client createdAt ?? now, updated_at = now.
 * - Row present -> version mismatch vs `baseVersion` (default 0) is a
 *   conflict (skip + collect `{table,id,serverRow}` in client shape,
 *   server wins); match updates all domain fields, version++, updated_at=now.
 *   Soft-delete upserts (deletedAt set) follow the same path.
 * - Deletes: present+match -> tombstone (deleted_at=now, version++);
 *   absent -> applied no-op (version 0 entry); mismatch -> conflict.
 * - Settings: id forced to the session user id; same version rules.
 * - An id already owned by ANOTHER user is never overwritten or leaked:
 *   it conflicts with `serverRow: null`.
 * - Concurrency (fix round 1): `applyPush` runs in a DB transaction when
 *   the DbLike supports one (both drizzle pg drivers do), AND every
 *   update/delete is conditional CAS — `WHERE id AND user_id AND
 *   version=baseVersion` (settings: `id AND version`) via `RETURNING`.
 *   0 returned rows (a concurrent writer won between SELECT and UPDATE)
 *   is treated as a conflict with a freshly re-read serverRow. The CAS
 *   is the load-bearing piece; the transaction alone (read-committed)
 *   would not close the read-then-write race, but it does make a
 *   mid-push throw roll back the whole push instead of partial-applying.
 * - FK owner checks (fix round 1): `conversations.projectId`,
 *   `messages.conversationId`, `messages.editedFromId` must reference
 *   rows owned by the session user. Violations skip the write and
 *   conflict — `serverRow: null` on insert, the caller's own existing
 *   row on update (no cross-user leak, matching the id-owner rule).
 *   Parent rows inserted earlier in the SAME push satisfy the check
 *   because phases are ordered and checks run against the DB after
 *   the parent phases have written (visible inside the transaction).
 *
 * Apply order: projects, conversations, messages, settings, deletes —
 * so same-push FK references (project -> conversation -> message) insert
 * parents first. `messageCount` counters are NOT touched here (Task 9);
 * on conversation UPDATE the server counters are preserved (client
 * values ignored — final-review M3), on INSERT client values are kept.
 *
 * Model validation (final-review Issue 5): a conversation upsert whose
 * (providerId, modelId) pair CHANGES (or inserts) must be enabled for
 * the caller (`listAllModels` with the live settings `paidEnabled`);
 * otherwise it conflicts (own row on update, null on insert — no write,
 * no leak). An unchanged pair is grandfathered even if the model was
 * since disabled. Tombstone upserts (deletedAt set) skip validation —
 * a delete intent must never be blocked by model enablement. Import
 * (`lib/server/data.ts`) deliberately does NOT model-validate:
 * restoring a backup whose models were since disabled must keep
 * restore fidelity; only FK ownership is enforced there.
 * Conversation deletes cascade-tombstone live messages in the same
 * transaction (prd §6 invariant, final-review Issue 2).
 */

function baseVersionOf(item: {
	baseVersion?: number | null;
}): number {
	const value = item.baseVersion;
	return typeof value === "number" && Number.isFinite(value) && value >= 0
		? Math.floor(value)
		: 0;
}

export async function applyPush(
	db: DbLike,
	userId: string,
	body: PushBody,
): Promise<PushResult> {
	// Transactional when the driver supports it (node-postgres and pglite
	// both inherit PgDatabase.transaction); the CAS updates below remain
	// the correctness backstop for concurrent writers. The tx client is
	// cast to DbLike at this boundary — it exposes the same
	// select/insert/update surface helpers use.
	const transactional = db as unknown as {
		transaction?: (
			cb: (tx: DbLike) => Promise<PushResult>,
		) => Promise<PushResult>;
	};
	if (typeof transactional.transaction === "function") {
		return transactional.transaction((tx) =>
			applyPushInner(tx, userId, body),
		);
	}
	return applyPushInner(db, userId, body);
}

async function applyPushInner(
	db: DbLike,
	userId: string,
	body: PushBody,
): Promise<PushResult> {
	const now = Date.now();
	const applied: AppliedEntry[] = [];
	const conflicts: ConflictEntry[] = [];
	const upserts = body.upserts ?? {};

	// --- projects -----------------------------------------------------------
	for (const item of upserts.projects ?? []) {
		await applyProject(db, userId, item, now, applied, conflicts);
	}

	// --- conversations ------------------------------------------------------
	for (const item of upserts.conversations ?? []) {
		await applyConversation(db, userId, item, now, applied, conflicts);
	}

	// --- messages -----------------------------------------------------------
	for (const item of upserts.messages ?? []) {
		await applyMessage(db, userId, item, now, applied, conflicts);
	}

	// --- settings (single row, id = userId forced) --------------------------
	if (upserts.settings) {
		await applySettings(db, userId, upserts.settings, now, applied, conflicts);
	}

	// --- deletes ------------------------------------------------------------
	for (const del of body.deletes ?? []) {
		if (del.table === "projects") {
			await applyDeleteProject(db, userId, del, now, applied, conflicts);
		} else if (del.table === "conversations") {
			await applyDeleteConversation(db, userId, del, now, applied, conflicts);
		} else {
			await applyDeleteMessage(db, userId, del, now, applied, conflicts);
		}
	}

	return { applied, conflicts };
}

/** FK owner checks: referenced parent must exist AND belong to `userId`. */
async function projectOwnedBy(
	db: DbLike,
	userId: string,
	id: string,
): Promise<boolean> {
	const rows = await db
		.select({ id: projects.id })
		.from(projects)
		.where(and(eq(projects.id, id), eq(projects.userId, userId)))
		.limit(1);
	return rows.length > 0;
}

async function conversationOwnedBy(
	db: DbLike,
	userId: string,
	id: string,
): Promise<boolean> {
	const rows = await db
		.select({ id: conversations.id })
		.from(conversations)
		.where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
		.limit(1);
	return rows.length > 0;
}

async function messageOwnedBy(
	db: DbLike,
	userId: string,
	id: string,
): Promise<boolean> {
	const rows = await db
		.select({ id: messages.id })
		.from(messages)
		.where(and(eq(messages.id, id), eq(messages.userId, userId)))
		.limit(1);
	return rows.length > 0;
}

async function applyProject(
	db: DbLike,
	userId: string,
	item: ClientProjectPush,
	now: number,
	applied: AppliedEntry[],
	conflicts: ConflictEntry[],
): Promise<void> {
	const byId = (
		await db.select().from(projects).where(eq(projects.id, item.id)).limit(1)
	)[0];
	// Id owned by another user: never overwrite or leak it (null serverRow).
	if (byId && byId.userId !== userId) {
		conflicts.push({ table: "projects", id: item.id, serverRow: null });
		return;
	}
	const existing = byId;

	if (!existing) {
		await db.insert(projects).values({
			id: item.id,
			userId,
			name: item.name,
			description: item.description ?? null,
			instructions: item.instructions ?? null,
			icon: item.icon ?? null,
			color: item.color ?? null,
			version: 1,
			createdAt: item.createdAt ?? now,
			updatedAt: now,
			deletedAt: item.deletedAt ?? null,
		});
		applied.push({ table: "projects", id: item.id, version: 1 });
		return;
	}

	if (existing.version !== baseVersionOf(item)) {
		conflicts.push({
			table: "projects",
			id: item.id,
			serverRow: projectToClient(existing),
		});
		return;
	}

	const version = existing.version + 1;
	const returned = await db
		.update(projects)
		.set({
			name: item.name,
			description: item.description ?? null,
			instructions: item.instructions ?? null,
			icon: item.icon ?? null,
			color: item.color ?? null,
			deletedAt: item.deletedAt ?? null,
			version,
			updatedAt: now,
		})
		.where(
			and(
				eq(projects.id, item.id),
				eq(projects.userId, userId),
				eq(projects.version, baseVersionOf(item)),
			),
		)
		.returning();
	if (returned.length === 0) {
		const fresh = (
			await db
				.select()
				.from(projects)
				.where(and(eq(projects.id, item.id), eq(projects.userId, userId)))
				.limit(1)
		)[0];
		conflicts.push({
			table: "projects",
			id: item.id,
			serverRow: fresh ? projectToClient(fresh) : null,
		});
		return;
	}
	applied.push({ table: "projects", id: item.id, version });
}

/** Live-settings-aware model-enable check for one (provider, model) pair. */
async function isPairEnabled(
	db: DbLike,
	userId: string,
	providerId: string,
	modelId: string,
): Promise<boolean> {
	const rows = await db
		.select({ paidModelsEnabled: userSettings.paidModelsEnabled })
		.from(userSettings)
		.where(and(eq(userSettings.id, userId), isNull(userSettings.deletedAt)))
		.limit(1);
	const paidEnabled = rows[0]?.paidModelsEnabled ?? false;
	return listAllModels({ paidEnabled }).some(
		(m) => m.providerId === providerId && m.id === modelId && m.enabled,
	);
}

async function applyConversation(
	db: DbLike,
	userId: string,
	item: ClientConversationPush,
	now: number,
	applied: AppliedEntry[],
	conflicts: ConflictEntry[],
): Promise<void> {
	const byId = (
		await db
			.select()
			.from(conversations)
			.where(eq(conversations.id, item.id))
			.limit(1)
	)[0];
	if (byId && byId.userId !== userId) {
		conflicts.push({ table: "conversations", id: item.id, serverRow: null });
		return;
	}
	const existing = byId;

	if (!existing) {
		// Insert: the pair is new, so it must be enabled (tombstones exempt).
		if (
			item.deletedAt == null &&
			!(await isPairEnabled(db, userId, item.providerId, item.modelId))
		) {
			conflicts.push({ table: "conversations", id: item.id, serverRow: null });
			return;
		}
		if (
			item.projectId != null &&
			!(await projectOwnedBy(db, userId, item.projectId))
		) {
			conflicts.push({ table: "conversations", id: item.id, serverRow: null });
			return;
		}
		await db.insert(conversations).values({
			id: item.id,
			userId,
			title: item.title,
			projectId: item.projectId ?? null,
			providerId: item.providerId,
			modelId: item.modelId,
			systemInstruction: item.systemInstruction ?? null,
			archivedAt: item.archivedAt ?? null,
			pinned: item.pinned,
			messageCount: item.messageCount,
			lastMessageAt: item.lastMessageAt ?? null,
			version: 1,
			createdAt: item.createdAt ?? now,
			updatedAt: now,
			deletedAt: item.deletedAt ?? null,
		});
		applied.push({ table: "conversations", id: item.id, version: 1 });
		return;
	}

	if (existing.version !== baseVersionOf(item)) {
		conflicts.push({
			table: "conversations",
			id: item.id,
			serverRow: conversationToClient(existing),
		});
		return;
	}

	// Pair-change validation (Issue 5): only a CHANGED pair must be
	// enabled; an unchanged pair is grandfathered even if that model
	// has since been disabled. Tombstone upserts are exempt.
	const pairChanged =
		existing.providerId !== item.providerId ||
		existing.modelId !== item.modelId;
	if (
		pairChanged &&
		item.deletedAt == null &&
		!(await isPairEnabled(db, userId, item.providerId, item.modelId))
	) {
		conflicts.push({
			table: "conversations",
			id: item.id,
			serverRow: conversationToClient(existing),
		});
		return;
	}

	if (
		item.projectId != null &&
		!(await projectOwnedBy(db, userId, item.projectId))
	) {
		conflicts.push({
			table: "conversations",
			id: item.id,
			serverRow: conversationToClient(existing),
		});
		return;
	}

	const version = existing.version + 1;
	const returned = await db
		.update(conversations)
		.set({
			title: item.title,
			projectId: item.projectId ?? null,
			providerId: item.providerId,
			modelId: item.modelId,
			systemInstruction: item.systemInstruction ?? null,
			archivedAt: item.archivedAt ?? null,
			pinned: item.pinned,
			// M3: server counters win on update (client values ignored);
			// insert (above) keeps the client's counters.
			messageCount: existing.messageCount,
			lastMessageAt: existing.lastMessageAt,
			deletedAt: item.deletedAt ?? null,
			version,
			updatedAt: now,
		})
		.where(
			and(
				eq(conversations.id, item.id),
				eq(conversations.userId, userId),
				eq(conversations.version, baseVersionOf(item)),
			),
		)
		.returning();
	if (returned.length === 0) {
		const fresh = (
			await db
				.select()
				.from(conversations)
				.where(
					and(eq(conversations.id, item.id), eq(conversations.userId, userId)),
				)
				.limit(1)
		)[0];
		conflicts.push({
			table: "conversations",
			id: item.id,
			serverRow: fresh ? conversationToClient(fresh) : null,
		});
		return;
	}
	applied.push({ table: "conversations", id: item.id, version });
}

async function applyMessage(
	db: DbLike,
	userId: string,
	item: ClientMessagePush,
	now: number,
	applied: AppliedEntry[],
	conflicts: ConflictEntry[],
): Promise<void> {
	const byId = (
		await db.select().from(messages).where(eq(messages.id, item.id)).limit(1)
	)[0];
	if (byId && byId.userId !== userId) {
		conflicts.push({ table: "messages", id: item.id, serverRow: null });
		return;
	}
	const existing = byId;

	if (!existing) {
		if (
			!(await conversationOwnedBy(db, userId, item.conversationId)) ||
			(item.editedFromId != null &&
				!(await messageOwnedBy(db, userId, item.editedFromId)))
		) {
			conflicts.push({ table: "messages", id: item.id, serverRow: null });
			return;
		}
		await db.insert(messages).values({
			id: item.id,
			userId,
			conversationId: item.conversationId,
			role: item.role,
			blocks: item.blocks,
			modelUsed: (item.modelUsed ?? null) as never,
			usage: (item.usage ?? null) as never,
			editedFromId: item.editedFromId ?? null,
			attachments: (item.attachments ?? null) as never,
			version: 1,
			createdAt: item.createdAt ?? now,
			updatedAt: now,
			deletedAt: item.deletedAt ?? null,
		});
		applied.push({ table: "messages", id: item.id, version: 1 });
		return;
	}

	if (existing.version !== baseVersionOf(item)) {
		conflicts.push({
			table: "messages",
			id: item.id,
			serverRow: messageToClient(existing),
		});
		return;
	}

	if (
		!(await conversationOwnedBy(db, userId, item.conversationId)) ||
		(item.editedFromId != null &&
			!(await messageOwnedBy(db, userId, item.editedFromId)))
	) {
		conflicts.push({
			table: "messages",
			id: item.id,
			serverRow: messageToClient(existing),
		});
		return;
	}

	const version = existing.version + 1;
	const returned = await db
		.update(messages)
		.set({
			conversationId: item.conversationId,
			role: item.role,
			blocks: item.blocks,
			modelUsed: (item.modelUsed ?? null) as never,
			usage: (item.usage ?? null) as never,
			editedFromId: item.editedFromId ?? null,
			attachments: (item.attachments ?? null) as never,
			deletedAt: item.deletedAt ?? null,
			version,
			updatedAt: now,
		})
		.where(
			and(
				eq(messages.id, item.id),
				eq(messages.userId, userId),
				eq(messages.version, baseVersionOf(item)),
			),
		)
		.returning();
	if (returned.length === 0) {
		const fresh = (
			await db
				.select()
				.from(messages)
				.where(and(eq(messages.id, item.id), eq(messages.userId, userId)))
				.limit(1)
		)[0];
		conflicts.push({
			table: "messages",
			id: item.id,
			serverRow: fresh ? messageToClient(fresh) : null,
		});
		return;
	}
	applied.push({ table: "messages", id: item.id, version });
}

async function applySettings(
	db: DbLike,
	userId: string,
	item: ClientSettingsPush,
	now: number,
	applied: AppliedEntry[],
	conflicts: ConflictEntry[],
): Promise<void> {
	const existing = (
		await db
			.select()
			.from(userSettings)
			.where(eq(userSettings.id, userId))
			.limit(1)
	)[0];

	if (!existing) {
		await db.insert(userSettings).values({
			id: userId,
			theme: item.theme,
			customInstructions: item.customInstructions ?? null,
			enterToSend: item.enterToSend,
			defaultProviderId: item.defaultProviderId ?? null,
			defaultModelId: item.defaultModelId ?? null,
			paidModelsEnabled: item.paidModelsEnabled,
			version: 1,
			createdAt: item.createdAt ?? now,
			updatedAt: now,
			deletedAt: item.deletedAt ?? null,
		});
		applied.push({ table: "settings", id: userId, version: 1 });
		return;
	}

	if (existing.version !== baseVersionOf(item)) {
		conflicts.push({
			table: "settings",
			id: userId,
			serverRow: settingsToClient(existing),
		});
		return;
	}

	const version = existing.version + 1;
	const returned = await db
		.update(userSettings)
		.set({
			theme: item.theme,
			customInstructions: item.customInstructions ?? null,
			enterToSend: item.enterToSend,
			defaultProviderId: item.defaultProviderId ?? null,
			defaultModelId: item.defaultModelId ?? null,
			paidModelsEnabled: item.paidModelsEnabled,
			deletedAt: item.deletedAt ?? null,
			version,
			updatedAt: now,
		})
		.where(
			and(
				eq(userSettings.id, userId),
				eq(userSettings.version, baseVersionOf(item)),
			),
		)
		.returning();
	if (returned.length === 0) {
		const fresh = (
			await db
				.select()
				.from(userSettings)
				.where(eq(userSettings.id, userId))
				.limit(1)
		)[0];
		conflicts.push({
			table: "settings",
			id: userId,
			serverRow: fresh ? settingsToClient(fresh) : null,
		});
		return;
	}
	applied.push({ table: "settings", id: userId, version });
}

async function applyDeleteProject(
	db: DbLike,
	userId: string,
	del: { id: string; baseVersion: number },
	now: number,
	applied: AppliedEntry[],
	conflicts: ConflictEntry[],
): Promise<void> {
	const byId = (
		await db.select().from(projects).where(eq(projects.id, del.id)).limit(1)
	)[0];
	if (byId && byId.userId !== userId) {
		conflicts.push({ table: "projects", id: del.id, serverRow: null });
		return;
	}
	const existing = byId;
	if (!existing) {
		applied.push({ table: "projects", id: del.id, version: 0 });
		return;
	}
	if (existing.version !== del.baseVersion) {
		conflicts.push({
			table: "projects",
			id: del.id,
			serverRow: projectToClient(existing),
		});
		return;
	}
	const version = existing.version + 1;
	const returned = await db
		.update(projects)
		.set({ deletedAt: now, version, updatedAt: now })
		.where(
			and(
				eq(projects.id, del.id),
				eq(projects.userId, userId),
				eq(projects.version, del.baseVersion),
			),
		)
		.returning();
	if (returned.length === 0) {
		const fresh = (
			await db
				.select()
				.from(projects)
				.where(and(eq(projects.id, del.id), eq(projects.userId, userId)))
				.limit(1)
		)[0];
		conflicts.push({
			table: "projects",
			id: del.id,
			serverRow: fresh ? projectToClient(fresh) : null,
		});
		return;
	}
	applied.push({ table: "projects", id: del.id, version });
}

async function applyDeleteConversation(
	db: DbLike,
	userId: string,
	del: { id: string; baseVersion: number },
	now: number,
	applied: AppliedEntry[],
	conflicts: ConflictEntry[],
): Promise<void> {
	const byId = (
		await db
			.select()
			.from(conversations)
			.where(eq(conversations.id, del.id))
			.limit(1)
	)[0];
	if (byId && byId.userId !== userId) {
		conflicts.push({ table: "conversations", id: del.id, serverRow: null });
		return;
	}
	const existing = byId;
	if (!existing) {
		applied.push({ table: "conversations", id: del.id, version: 0 });
		return;
	}
	if (existing.version !== del.baseVersion) {
		conflicts.push({
			table: "conversations",
			id: del.id,
			serverRow: conversationToClient(existing),
		});
		return;
	}
	const version = existing.version + 1;
	const returned = await db
		.update(conversations)
		.set({ deletedAt: now, version, updatedAt: now })
		.where(
			and(
				eq(conversations.id, del.id),
				eq(conversations.userId, userId),
				eq(conversations.version, del.baseVersion),
			),
		)
		.returning();
	if (returned.length === 0) {
		const fresh = (
			await db
				.select()
				.from(conversations)
				.where(
					and(eq(conversations.id, del.id), eq(conversations.userId, userId)),
				)
				.limit(1)
		)[0];
		conflicts.push({
			table: "conversations",
			id: del.id,
			serverRow: fresh ? conversationToClient(fresh) : null,
		});
		return;
	}
	// Cascade (Issue 2): tombstone the conversation's live messages in
	// the same transaction (deleted_at=now monotonic per row, version++).
	// No separate applied entries — the conversation entry is the push
	// receipt; message tombstones reach other devices via pull.
	const liveMessages = await db
		.select({
			id: messages.id,
			version: messages.version,
			updatedAt: messages.updatedAt,
		})
		.from(messages)
		.where(
			and(
				eq(messages.conversationId, del.id),
				eq(messages.userId, userId),
				isNull(messages.deletedAt),
			),
		);
	for (const row of liveMessages) {
		const ts = Math.max(now, row.updatedAt + 1);
		await db
			.update(messages)
			.set({ deletedAt: ts, version: row.version + 1, updatedAt: ts })
			.where(
				and(
					eq(messages.id, row.id),
					eq(messages.userId, userId),
					isNull(messages.deletedAt),
				),
			);
	}
	applied.push({ table: "conversations", id: del.id, version });
}

async function applyDeleteMessage(
	db: DbLike,
	userId: string,
	del: { id: string; baseVersion: number },
	now: number,
	applied: AppliedEntry[],
	conflicts: ConflictEntry[],
): Promise<void> {
	const byId = (
		await db.select().from(messages).where(eq(messages.id, del.id)).limit(1)
	)[0];
	if (byId && byId.userId !== userId) {
		conflicts.push({ table: "messages", id: del.id, serverRow: null });
		return;
	}
	const existing = byId;
	if (!existing) {
		applied.push({ table: "messages", id: del.id, version: 0 });
		return;
	}
	if (existing.version !== del.baseVersion) {
		conflicts.push({
			table: "messages",
			id: del.id,
			serverRow: messageToClient(existing),
		});
		return;
	}
	const version = existing.version + 1;
	const returned = await db
		.update(messages)
		.set({ deletedAt: now, version, updatedAt: now })
		.where(
			and(
				eq(messages.id, del.id),
				eq(messages.userId, userId),
				eq(messages.version, del.baseVersion),
			),
		)
		.returning();
	if (returned.length === 0) {
		const fresh = (
			await db
				.select()
				.from(messages)
				.where(and(eq(messages.id, del.id), eq(messages.userId, userId)))
				.limit(1)
		)[0];
		conflicts.push({
			table: "messages",
			id: del.id,
			serverRow: fresh ? messageToClient(fresh) : null,
		});
		return;
	}
	applied.push({ table: "messages", id: del.id, version });
}

/**
 * Pull: every row of the 4 synced tables owned by `userId` with
 * `updated_at > since`, INCLUDING tombstones (deleted_at non-null), in
 * client shapes. `settings` is the current row only when updated>since
 * (else null — the client keeps its cached copy). `serverTime` is captured
 * BEFORE the queries so a row written mid-pull is not skipped next pull.
 */
export async function fetchPull(
	db: DbLike,
	userId: string,
	since: number,
): Promise<PullResponse> {
	const serverTime = Date.now();

	const conversationRows = await db
		.select()
		.from(conversations)
		.where(
			and(eq(conversations.userId, userId), gt(conversations.updatedAt, since)),
		);
	const messageRows = await db
		.select()
		.from(messages)
		.where(and(eq(messages.userId, userId), gt(messages.updatedAt, since)));
	const projectRows = await db
		.select()
		.from(projects)
		.where(and(eq(projects.userId, userId), gt(projects.updatedAt, since)));
	const settingsRows = await db
		.select()
		.from(userSettings)
		.where(and(eq(userSettings.id, userId), gt(userSettings.updatedAt, since)))
		.limit(1);

	return {
		conversations: conversationRows.map((row) => conversationToClient(row)),
		messages: messageRows.map((row) => messageToClient(row)),
		projects: projectRows.map((row) => projectToClient(row)),
		settings: settingsRows[0] ? settingsToClient(settingsRows[0]) : null,
		serverTime,
	};
}
