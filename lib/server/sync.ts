import { and, eq, gt } from "drizzle-orm";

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
 *
 * Apply order: projects, conversations, messages, settings, deletes —
 * so same-push FK references (project -> conversation -> message) insert
 * parents first. `messageCount` counters are NOT touched here (Task 9).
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
	await db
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
		.where(and(eq(projects.id, item.id), eq(projects.userId, userId)));
	applied.push({ table: "projects", id: item.id, version });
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

	const version = existing.version + 1;
	await db
		.update(conversations)
		.set({
			title: item.title,
			projectId: item.projectId ?? null,
			providerId: item.providerId,
			modelId: item.modelId,
			systemInstruction: item.systemInstruction ?? null,
			archivedAt: item.archivedAt ?? null,
			pinned: item.pinned,
			messageCount: item.messageCount,
			lastMessageAt: item.lastMessageAt ?? null,
			deletedAt: item.deletedAt ?? null,
			version,
			updatedAt: now,
		})
		.where(
			and(eq(conversations.id, item.id), eq(conversations.userId, userId)),
		);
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

	const version = existing.version + 1;
	await db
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
		.where(and(eq(messages.id, item.id), eq(messages.userId, userId)));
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
	await db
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
		.where(eq(userSettings.id, userId));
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
	await db
		.update(projects)
		.set({ deletedAt: now, version, updatedAt: now })
		.where(and(eq(projects.id, del.id), eq(projects.userId, userId)));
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
	await db
		.update(conversations)
		.set({ deletedAt: now, version, updatedAt: now })
		.where(
			and(eq(conversations.id, del.id), eq(conversations.userId, userId)),
		);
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
	await db
		.update(messages)
		.set({ deletedAt: now, version, updatedAt: now })
		.where(and(eq(messages.id, del.id), eq(messages.userId, userId)));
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
