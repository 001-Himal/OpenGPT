import { randomUUID } from "node:crypto";

import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import type { DbLike } from "./db/index";
import { conversations } from "./db/schema";
import { conversationToClient } from "../sync/protocol";
import type { Conversation } from "../../types/index";

/**
 * Conversation CRUD server core (Task 9 brief). Route handlers are thin
 * (requireUser -> 401, Zod -> 400, provider check -> 400); every function
 * here takes the session `userId` only and scopes + live-filters rows, so
 * another user's id is indistinguishable from absent (null -> route 404).
 *
 * Client-shape rows reuse the sync protocol mapper (`conversationToClient`).
 */

export const CreateConversationSchema = z.object({
	title: z.string().max(200).optional(),
	providerId: z.string().min(1),
	modelId: z.string().min(1),
	projectId: z.string().uuid().nullable().optional(),
});

export const PatchConversationSchema = z
	.object({
		title: z.string().max(200).optional(),
		providerId: z.string().min(1).optional(),
		modelId: z.string().min(1).optional(),
		archivedAt: z.number().finite().nullable().optional(),
		pinned: z.boolean().optional(),
	})
	.refine(
		(value) =>
			value.title !== undefined ||
			value.providerId !== undefined ||
			value.modelId !== undefined ||
			value.archivedAt !== undefined ||
			value.pinned !== undefined,
		{ message: "at least one field is required" },
	);

export type CreateConversationInput = z.infer<
	typeof CreateConversationSchema
>;
export type PatchConversationInput = z.infer<
	typeof PatchConversationSchema
>;

/** Monotonic per-row timestamp so patch/delete always advance `updatedAt`. */
function nextUpdatedAt(previous: number): number {
	return Math.max(Date.now(), previous + 1);
}

export async function listConversations(
	db: DbLike,
	userId: string,
): Promise<Conversation[]> {
	const rows = await db
		.select()
		.from(conversations)
		.where(
			and(
				eq(conversations.userId, userId),
				isNull(conversations.deletedAt),
			),
		)
		.orderBy(
			desc(
				sql`coalesce(${conversations.lastMessageAt}, ${conversations.updatedAt})`,
			),
		)
		.limit(200);
	return rows.map((row) => conversationToClient(row));
}

export async function createConversation(
	db: DbLike,
	userId: string,
	input: {
		title?: string;
		providerId: string;
		modelId: string;
		projectId?: string | null;
	},
): Promise<Conversation> {
	const now = Date.now();
	const row: Conversation = {
		id: randomUUID(),
		userId,
		title: input.title ?? "New chat",
		projectId: input.projectId ?? null,
		providerId: input.providerId,
		modelId: input.modelId,
		systemInstruction: null,
		archivedAt: null,
		pinned: false,
		messageCount: 0,
		lastMessageAt: now,
		version: 1,
		createdAt: now,
		updatedAt: now,
		deletedAt: null,
	};
	await db.insert(conversations).values(row);
	return conversationToClient(row);
}

export async function getConversation(
	db: DbLike,
	userId: string,
	id: string,
): Promise<Conversation | null> {
	const rows = await db
		.select()
		.from(conversations)
		.where(
			and(
				eq(conversations.id, id),
				eq(conversations.userId, userId),
				isNull(conversations.deletedAt),
			),
		)
		.limit(1);
	return rows[0] ? conversationToClient(rows[0]) : null;
}

export async function patchConversation(
	db: DbLike,
	userId: string,
	id: string,
	patch: PatchConversationInput,
): Promise<Conversation | null> {
	const existing = await getConversation(db, userId, id);
	if (!existing) return null;

	const set: Partial<Conversation> = {
		version: existing.version + 1,
		updatedAt: nextUpdatedAt(existing.updatedAt),
	};
	if (patch.title !== undefined) set.title = patch.title;
	if (patch.providerId !== undefined) set.providerId = patch.providerId;
	if (patch.modelId !== undefined) set.modelId = patch.modelId;
	if (patch.archivedAt !== undefined) set.archivedAt = patch.archivedAt;
	if (patch.pinned !== undefined) set.pinned = patch.pinned;

	await db
		.update(conversations)
		.set(set)
		.where(
			and(
				eq(conversations.id, id),
				eq(conversations.userId, userId),
				isNull(conversations.deletedAt),
			),
		);
	return conversationToClient({ ...existing, ...set });
}

export async function deleteConversation(
	db: DbLike,
	userId: string,
	id: string,
): Promise<{ id: string; version: number } | null> {
	const existing = await getConversation(db, userId, id);
	if (!existing) return null;

	const now = nextUpdatedAt(existing.updatedAt);
	const version = existing.version + 1;
	await db
		.update(conversations)
		.set({ deletedAt: now, version, updatedAt: now })
		.where(
			and(
				eq(conversations.id, id),
				eq(conversations.userId, userId),
				isNull(conversations.deletedAt),
			),
		);
	return { id, version };
}
