import type { Conversation, Message } from "../../types/index";
import {
	db,
	type EnqueueOutboxInput,
	type OutboxEntry,
} from "./db";

export { db, HimalDb } from "./db";
export type {
	EnqueueOutboxInput,
	MetaEntry,
	OutboxEntity,
	OutboxEntry,
	OutboxOp,
} from "./db";

/**
 * Dexie cache repos (Task 2 normative names; Task 5/6 sync + stores build
 * on these). All rows are the camelCase server-row shapes from types/ —
 * sync serializes them verbatim.
 */

export async function cacheConversation(row: Conversation): Promise<void> {
	await db.conversations.put(row);
}

export async function listCachedConversations(): Promise<Conversation[]> {
	return db.conversations.orderBy("updatedAt").toArray();
}

export async function getCachedConversation(
	id: string,
): Promise<Conversation | undefined> {
	return db.conversations.get(id);
}

export async function deleteCachedConversation(id: string): Promise<void> {
	await db.conversations.delete(id);
}

export async function cacheMessage(row: Message): Promise<void> {
	await db.messages.put(row);
}

/** Messages of one conversation, oldest first (createdAt ascending). */
export async function listCachedMessages(
	conversationId: string,
): Promise<Message[]> {
	return db.messages
		.where("conversationId")
		.equals(conversationId)
		.sortBy("createdAt");
}

/** Append a pending sync write; returns the auto-incremented seq. */
export async function enqueueOutbox(
	op: EnqueueOutboxInput,
): Promise<number> {
	const entry: OutboxEntry = {
		entity: op.entity,
		entityId: op.entityId,
		op: op.op ?? "upsert",
		payload: op.payload,
		baseVersion: op.baseVersion ?? null,
		createdAt: op.createdAt ?? Date.now(),
	};
	return db.outbox.add(entry);
}

/** Pending outbox entries in enqueue order (oldest first). */
export async function pendingOutbox(): Promise<OutboxEntry[]> {
	return db.outbox.orderBy("seq").toArray();
}

export async function clearOutbox(seqs: number[]): Promise<void> {
	if (seqs.length === 0) return;
	await db.outbox.bulkDelete(seqs);
}

export async function getMeta(key: string): Promise<unknown> {
	const entry = await db.meta.get(key);
	return entry?.value;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
	await db.meta.put({ key, value });
}
