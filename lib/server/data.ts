import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import type { DbLike } from "./db/index";
import {
	attachments,
	conversations,
	memories,
	memorySources,
	messages,
	projects,
	providerConfigs,
	userSettings,
} from "./db/schema";
import {
	conversationToClient,
	messageToClient,
	projectToClient,
	settingsToClient,
	type ClientSettings,
} from "../sync/protocol";
import {
	buildExportBundle,
	type ExportBundle,
} from "../data/export-import";

/**
 * Data-management server core (Task 10 brief): full export, dedupe
 * import, and soft (tombstone) wipe of one user's app data, plus the settings
 * read/upsert behind GET/PATCH /api/settings. Every function takes the
 * session `userId` only — client-supplied userIds are never trusted.
 * Auth `user`/`session`/`account` rows are never touched by wipe.
 *
 * Import dedupe: a row whose id is already present (primary keys are
 * global, so presence under ANY owner counts — an id owned by another
 * user cannot be re-inserted) is skipped and counted. Settings are
 * upserted (insert if absent, else update fields with version++) and
 * are NOT counted in imported/skipped; memories/attachments in a bundle
 * are validated at parse time but not restored in Phase 1. Inserts run
 * in FK order (projects -> conversations -> messages) inside one
 * transaction, version=1, user_id forced to the session user,
 * `createdAt` preserved from the row, and `updatedAt` bumped to
 * max(now, preserved) so pull (`updated_at > since`) reaches every
 * device, importing and non-importing alike. FK targets must be owned
 * by the importer at insert time (pre-existing own rows, or rows
 * inserted earlier in this transaction from the bundle); any other
 * reference throws and rolls the whole import back. Any DB error
 * throws (the route maps it to 500 import_failed).
 */

export interface ImportResult {
	imported: number;
	skipped: number;
}

export interface WipeCounts {
	messages: number;
	attachments: number;
	memorySources: number;
	memories: number;
	conversations: number;
	projects: number;
	settings: number;
	providerConfigs: number;
}

/** PATCH /api/settings body (brief): partial, customInstructions max 8000. */
export const SettingsPatchSchema = z.object({
	theme: z.enum(["system", "light", "dark"]).optional(),
	customInstructions: z.string().max(8000).nullable().optional(),
	enterToSend: z.boolean().optional(),
	defaultProviderId: z.string().min(1).nullable().optional(),
	defaultModelId: z.string().min(1).nullable().optional(),
	paidModelsEnabled: z.boolean().optional(),
});

export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;

/** Defaults object returned by GET /api/settings when no row exists yet. */
export function defaultSettingsRow(userId: string): ClientSettings {
	return {
		id: userId,
		theme: "system",
		customInstructions: null,
		enterToSend: true,
		defaultProviderId: null,
		defaultModelId: null,
		paidModelsEnabled: false,
		version: 0,
		createdAt: 0,
		updatedAt: 0,
		deletedAt: null,
	};
}

/** Live settings row for `userId`, or the defaults object when absent. */
export async function getUserSettings(
	db: DbLike,
	userId: string,
): Promise<ClientSettings> {
	const rows = await db
		.select()
		.from(userSettings)
		.where(and(eq(userSettings.id, userId), isNull(userSettings.deletedAt)))
		.limit(1);
	const row = rows[0];
	return row ? settingsToClient(row) : defaultSettingsRow(userId);
}

/**
 * Upsert the caller's settings from a partial patch: insert defaults +
 * patch at version 1 when absent, otherwise update only the provided
 * fields with version++ (and clear any tombstone). Returns the row in
 * client shape.
 */
export async function upsertUserSettings(
	db: DbLike,
	userId: string,
	patch: SettingsPatch,
): Promise<ClientSettings> {
	const now = Date.now();
	const existing = (
		await db
			.select()
			.from(userSettings)
			.where(eq(userSettings.id, userId))
			.limit(1)
	)[0];

	if (!existing) {
		const row: ClientSettings = {
			...defaultSettingsRow(userId),
			...(patch.theme !== undefined ? { theme: patch.theme } : {}),
			...(patch.customInstructions !== undefined
				? { customInstructions: patch.customInstructions }
				: {}),
			...(patch.enterToSend !== undefined
				? { enterToSend: patch.enterToSend }
				: {}),
			...(patch.defaultProviderId !== undefined
				? { defaultProviderId: patch.defaultProviderId }
				: {}),
			...(patch.defaultModelId !== undefined
				? { defaultModelId: patch.defaultModelId }
				: {}),
			...(patch.paidModelsEnabled !== undefined
				? { paidModelsEnabled: patch.paidModelsEnabled }
				: {}),
			version: 1,
			createdAt: now,
			updatedAt: now,
			deletedAt: null,
		};
		await db.insert(userSettings).values(row);
		return row;
	}

	const version = existing.version + 1;
	const next: ClientSettings = {
		...settingsToClient(existing),
		...(patch.theme !== undefined ? { theme: patch.theme } : {}),
		...(patch.customInstructions !== undefined
			? { customInstructions: patch.customInstructions }
			: {}),
		...(patch.enterToSend !== undefined
			? { enterToSend: patch.enterToSend }
			: {}),
		...(patch.defaultProviderId !== undefined
			? { defaultProviderId: patch.defaultProviderId }
			: {}),
		...(patch.defaultModelId !== undefined
			? { defaultModelId: patch.defaultModelId }
			: {}),
		...(patch.paidModelsEnabled !== undefined
			? { paidModelsEnabled: patch.paidModelsEnabled }
			: {}),
		version,
		updatedAt: now,
		deletedAt: null,
	};
	await db
		.update(userSettings)
		.set({
			theme: next.theme,
			customInstructions: next.customInstructions,
			enterToSend: next.enterToSend,
			defaultProviderId: next.defaultProviderId,
			defaultModelId: next.defaultModelId,
			paidModelsEnabled: next.paidModelsEnabled,
			version,
			updatedAt: now,
			deletedAt: null,
		})
		.where(eq(userSettings.id, userId));
	return next;
}

// ---------------------------------------------------------------------------
// Export / import / wipe
// ---------------------------------------------------------------------------

type TransactionalDb = {
	transaction?: <T>(cb: (tx: DbLike) => Promise<T>) => Promise<T>;
};

function inTransaction<T>(
	db: DbLike,
	work: (tx: DbLike) => Promise<T>,
): Promise<T> {
	const transactional = db as unknown as TransactionalDb;
	if (typeof transactional.transaction === "function") {
		return transactional.transaction((tx) => work(tx));
	}
	return work(db);
}

/**
 * Export every live row owned by `userId` as a v1 bundle (deleted_at
 * IS NULL only; settings row or null). Rows are mapped to client shape
 * via the protocol mappers and run through `buildExportBundle`, so the
 * result is always a schema-valid bundle.
 */
export async function exportUserData(
	db: DbLike,
	userId: string,
): Promise<ExportBundle> {
	const projectRows = await db
		.select()
		.from(projects)
		.where(and(eq(projects.userId, userId), isNull(projects.deletedAt)))
		.orderBy(asc(projects.createdAt));
	const conversationRows = await db
		.select()
		.from(conversations)
		.where(
			and(eq(conversations.userId, userId), isNull(conversations.deletedAt)),
		)
		.orderBy(asc(conversations.createdAt));
	const messageRows = await db
		.select()
		.from(messages)
		.where(and(eq(messages.userId, userId), isNull(messages.deletedAt)))
		.orderBy(asc(messages.createdAt));
	const memoryRows = await db
		.select()
		.from(memories)
		.where(and(eq(memories.userId, userId), isNull(memories.deletedAt)))
		.orderBy(asc(memories.createdAt));
	const attachmentRows = await db
		.select()
		.from(attachments)
		.where(and(eq(attachments.userId, userId), isNull(attachments.deletedAt)))
		.orderBy(asc(attachments.createdAt));
	const settingsRows = await db
		.select()
		.from(userSettings)
		.where(and(eq(userSettings.id, userId), isNull(userSettings.deletedAt)))
		.limit(1);

	// Export defense (final-review fix): never export a message whose
	// conversation is not in the live exported set — orphan rows
	// (e.g. pre-cascade leftovers) would FK-throw a fresh import and
	// roll the whole restore back.
	const liveConversationIds = new Set(conversationRows.map((row) => row.id));
	const liveMessageRows = messageRows.filter((row) =>
		liveConversationIds.has(row.conversationId),
	);

	return buildExportBundle({
		projects: projectRows.map((row) => projectToClient(row)),
		conversations: conversationRows.map((row) => conversationToClient(row)),
		messages: liveMessageRows.map((row) => messageToClient(row)),
		memories: memoryRows as unknown[],
		attachments: attachmentRows as unknown[],
		settings: settingsRows[0] ? settingsToClient(settingsRows[0]) : null,
	});
}

async function rowExists(
	db: DbLike,
	table: DbLikeTable,
	id: string,
): Promise<boolean> {
	const column = table.id;
	const rows = await db.select({ id: column }).from(table).where(eq(column, id)).limit(1);
	return rows.length > 0;
}

type DbLikeTable = typeof projects | typeof conversations | typeof messages;

function preservedTime(value: number | undefined, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * Imported `updatedAt`: never move backwards — max(now, preserved) —
 * so rows land after every device's pull watermark (`updated_at >
 * since`) instead of staying invisible on non-importing devices.
 * `createdAt` stays preserved verbatim at the call sites.
 */
function importUpdatedAt(value: number | undefined, now: number): number {
	return Math.max(now, preservedTime(value, now));
}

/** FK owner check inside the import tx: parent row exists AND is the importer's. */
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

/**
 * Import a validated bundle for `userId` in one transaction: insert
 * projects/conversations/messages whose ids are not already present
 * (skipped otherwise), force user_id to the session user, version=1,
 * `createdAt` preserved, `updatedAt` = max(now, preserved); upsert
 * settings (insert, else update fields with version++). Conversation
 * `projectId` and message `conversationId` must reference rows owned
 * by the importer at insert time; otherwise the import throws and
 * rolls back. Returns `{ imported, skipped }` over the three row
 * tables. Any DB error throws and rolls the whole import back.
 */
export async function importUserData(
	db: DbLike,
	userId: string,
	bundle: ExportBundle,
): Promise<ImportResult> {
	return inTransaction(db, async (tx) => {
		const now = Date.now();
		let imported = 0;
		let skipped = 0;
		const data = bundle.data;

		for (const item of data.projects) {
			if (await rowExists(tx, projects, item.id)) {
				skipped += 1;
				continue;
			}
			await tx.insert(projects).values({
				id: item.id,
				userId,
				name: item.name,
				description: item.description ?? null,
				instructions: item.instructions ?? null,
				icon: item.icon ?? null,
				color: item.color ?? null,
				version: 1,
				createdAt: preservedTime(item.createdAt, now),
				updatedAt: importUpdatedAt(item.updatedAt, now),
				deletedAt: item.deletedAt ?? null,
			});
			imported += 1;
		}

		for (const item of data.conversations) {
			if (await rowExists(tx, conversations, item.id)) {
				skipped += 1;
				continue;
			}
			// FKs are global: a claimed projectId must be the importer's
			// own (pre-existing, or inserted above from this bundle).
			// Anything else would link into another user's tree — throw
			// so the whole import rolls back (route: import_failed).
			if (
				item.projectId != null &&
				!(await projectOwnedBy(tx, userId, item.projectId))
			) {
				throw new Error(
					"import_failed: conversation references a project not owned by the importer",
				);
			}
			await tx.insert(conversations).values({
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
				createdAt: preservedTime(item.createdAt, now),
				updatedAt: importUpdatedAt(item.updatedAt, now),
				deletedAt: item.deletedAt ?? null,
			});
			imported += 1;
		}

		for (const item of data.messages) {
			if (await rowExists(tx, messages, item.id)) {
				skipped += 1;
				continue;
			}
			// Same owner rule for the conversation FK: without it a
			// crafted bundle could attach the importer's messages to
			// another user's conversation (cascade-deleted on wipe).
			if (!(await conversationOwnedBy(tx, userId, item.conversationId))) {
				throw new Error(
					"import_failed: message references a conversation not owned by the importer",
				);
			}
			await tx.insert(messages).values({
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
				createdAt: preservedTime(item.createdAt, now),
				updatedAt: importUpdatedAt(item.updatedAt, now),
				deletedAt: item.deletedAt ?? null,
			});
			imported += 1;
		}

		if (data.settings) {
			const incoming = data.settings;
			const existing = (
				await tx
					.select()
					.from(userSettings)
					.where(eq(userSettings.id, userId))
					.limit(1)
			)[0];
			if (!existing) {
				await tx.insert(userSettings).values({
					id: userId,
					theme: incoming.theme,
					customInstructions: incoming.customInstructions ?? null,
					enterToSend: incoming.enterToSend,
					defaultProviderId: incoming.defaultProviderId ?? null,
					defaultModelId: incoming.defaultModelId ?? null,
					paidModelsEnabled: incoming.paidModelsEnabled,
					version: 1,
					createdAt: preservedTime(incoming.createdAt, now),
					updatedAt: importUpdatedAt(incoming.updatedAt, now),
					deletedAt: incoming.deletedAt ?? null,
				});
			} else {
				await tx
					.update(userSettings)
					.set({
						theme: incoming.theme ?? existing.theme,
						customInstructions:
							incoming.customInstructions !== undefined
								? incoming.customInstructions
								: existing.customInstructions,
						enterToSend: incoming.enterToSend ?? existing.enterToSend,
						defaultProviderId:
							incoming.defaultProviderId !== undefined
								? incoming.defaultProviderId
								: existing.defaultProviderId,
						defaultModelId:
							incoming.defaultModelId !== undefined
								? incoming.defaultModelId
								: existing.defaultModelId,
						paidModelsEnabled:
							incoming.paidModelsEnabled ?? existing.paidModelsEnabled,
						deletedAt: incoming.deletedAt ?? null,
						version: existing.version + 1,
						updatedAt: importUpdatedAt(incoming.updatedAt, now),
					})
					.where(eq(userSettings.id, userId));
			}
		}

		return { imported, skipped };
	});
}

type WipeTable =
	| typeof conversations
	| typeof messages
	| typeof projects
	| typeof memories
	| typeof memorySources
	| typeof attachments
	| typeof providerConfigs;

/**
 * Tombstone every LIVE row of one owned table in the wipe tx:
 * deleted_at = updated_at = max(now, updated_at+1) (monotonic so pull
 * watermarks always pass it), version++. Already-tombstoned rows are
 * left untouched and uncounted. Returns rows tombstoned.
 */
async function tombstoneTable(
	tx: DbLike,
	table: WipeTable,
	userId: string,
	now: number,
): Promise<number> {
	const rows = await tx
		.select({
			id: table.id,
			version: table.version,
			updatedAt: table.updatedAt,
		})
		.from(table)
		.where(and(eq(table.userId, userId), isNull(table.deletedAt)));
	for (const row of rows) {
		const ts = Math.max(now, row.updatedAt + 1);
		await tx
			.update(table)
			.set({
				deletedAt: ts,
				version: row.version + 1,
				updatedAt: ts,
			} as never)
			.where(
				and(
					eq(table.id, row.id),
					eq(table.userId, userId),
					isNull(table.deletedAt),
				),
			);
	}
	return rows.length;
}

/**
 * SOFT-delete (tombstone) every app-data row owned by `userId` in one
 * transaction and return per-table tombstoned counts (live rows only).
 * Auth user/session rows are KEPT.
 *
 * Final-review fix (supersedes the Task 10 hard delete): hard-deleted
 * ids let a stale second device resurrect wiped data — its push
 * re-inserts absent ids at version 1 and pull never prunes them.
 * Tombstones instead CAS-conflict stale pushes (baseVersion mismatch
 * vs the bumped version) and the server-wins tombstone overwrites
 * stale caches on pull. Trade-off: wiped ids stay reserved as
 * tombstones, so the same ids cannot be re-imported under a different
 * user (global-PK dedupe) — accepted tombstone semantics.
 */
export async function wipeUserData(
	db: DbLike,
	userId: string,
): Promise<WipeCounts> {
	return inTransaction(db, async (tx) => {
		const now = Date.now();
		const memorySourcesCount = await tombstoneTable(
			tx,
			memorySources,
			userId,
			now,
		);
		const attachmentsCount = await tombstoneTable(
			tx,
			attachments,
			userId,
			now,
		);
		const messagesCount = await tombstoneTable(tx, messages, userId, now);
		const memoriesCount = await tombstoneTable(tx, memories, userId, now);
		const conversationsCount = await tombstoneTable(
			tx,
			conversations,
			userId,
			now,
		);
		const projectsCount = await tombstoneTable(tx, projects, userId, now);
		const providerConfigsCount = await tombstoneTable(
			tx,
			providerConfigs,
			userId,
			now,
		);

		// Settings: singleton row keyed by the user id itself.
		const settingsRows = await tx
			.select({
				id: userSettings.id,
				version: userSettings.version,
				updatedAt: userSettings.updatedAt,
			})
			.from(userSettings)
			.where(
				and(eq(userSettings.id, userId), isNull(userSettings.deletedAt)),
			);
		for (const row of settingsRows) {
			const ts = Math.max(now, row.updatedAt + 1);
			await tx
				.update(userSettings)
				.set({
					deletedAt: ts,
					version: row.version + 1,
					updatedAt: ts,
				})
				.where(
					and(
						eq(userSettings.id, userId),
						isNull(userSettings.deletedAt),
					),
				);
		}

		return {
			messages: messagesCount,
			attachments: attachmentsCount,
			memorySources: memorySourcesCount,
			memories: memoriesCount,
			conversations: conversationsCount,
			projects: projectsCount,
			settings: settingsRows.length,
			providerConfigs: providerConfigsCount,
		};
	});
}

