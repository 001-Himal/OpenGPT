import { randomUUID } from "node:crypto";

import { and, eq, isNull, sql } from "drizzle-orm";

import type { DbLike } from "./db/index";
import { conversations, messages } from "./db/schema";
import type { MessageUsage, ModelUsed } from "../../types/index";

/**
 * Persisting assistant messages + usage (Task 4 brief).
 *
 * Writers supply epoch-ms timestamps (Task 2 carryover): `createdAt` /
 * `updatedAt` are `Date.now()` here because this IS the server write path,
 * and `version` starts at 1 (server-incremented on later writes).
 *
 * `stopped:true` (client disconnect/abort) is folded into the `usage` jsonb
 * (`{...usage, stopped:true}`) — the schema has no stopped column, and
 * `modelUsed` is still recorded so partial generations stay attributable.
 */

export interface PersistAssistantMessageInput {
	/** R5 (Task 6): explicit row id; generated when omitted. */
	id?: string;
	userId: string;
	conversationId: string;
	modelId: string;
	providerId: string;
	text: string;
	/**
	 * Provider usage (StreamUsage from a `done`/`usage` event, or a stored
	 * MessageUsage). Normalized to the `messages.usage` jsonb shape inside.
	 */
	usage?:
		| MessageUsage
		| {
				promptTokens?: number;
				completionTokens?: number;
				totalTokens?: number;
		  }
		| null;
	stopped?: boolean;
}

export async function persistAssistantMessage(
	db: DbLike,
	input: PersistAssistantMessageInput,
): Promise<string> {
	const now = Date.now();
	const modelUsed: ModelUsed = {
		providerId: input.providerId,
		modelId: input.modelId,
	};
	const usageRecord: Record<string, unknown> = { ...(input.usage ?? {}) };
	if (input.stopped) usageRecord.stopped = true;
	const usage: MessageUsage | null =
		Object.keys(usageRecord).length > 0
			? (usageRecord as MessageUsage)
			: null;

	// Id generated here (not via INSERT ... RETURNING) so the DbLike union
	// (NodePg | PGlite insert builders) needs no returning() call.
	const id = input.id ?? randomUUID();
	await db
		.insert(messages)
		.values({
			id,
			userId: input.userId,
			conversationId: input.conversationId,
			role: "assistant",
			blocks: [{ type: "text", text: input.text }],
			modelUsed,
			usage,
			editedFromId: null,
			attachments: null,
			version: 1,
			createdAt: now,
			updatedAt: now,
			deletedAt: null,
		});

	return id;
}

/**
 * Recompute a conversation's counters from its live messages (Task 9
 * drive-by, Task 4 ruling): `messageCount` = count of non-deleted messages
 * in the conversation owned by `userId`, `lastMessageAt` = max created_at.
 * One scoped SQL UPDATE on `conversations` (subqueries correlate on the
 * conversation id); a conversation owned by another user matches no row,
 * so cross-user touches are no-ops. `version` is deliberately NOT bumped
 * (counters are server-derived; bumping it would make the owner's next
 * sync push conflict against its own chat), while `updatedAt` advances so
 * the next sync pull propagates the fresh counters to clients. Monotonicity
 * (Task 11): SQL `GREATEST(now, updated_at + 1)`, so a same-ms (or
 * clock-skewed) double-touch still strictly advances the row and sync
 * ordering never sees a stale/equal timestamp.
 */
export async function touchConversationCounters(
	db: DbLike,
	userId: string,
	conversationId: string,
): Promise<void> {
	const liveMessages = sql`messages.user_id = ${userId}
		AND messages.deleted_at IS NULL`;
	await db
		.update(conversations)
		.set({
			messageCount: sql<number>`(SELECT COUNT(*)::int FROM messages
				WHERE messages.conversation_id = ${conversations.id}
				AND ${liveMessages})`,
			lastMessageAt: sql<number>`(SELECT MAX(messages.created_at)
				FROM messages
				WHERE messages.conversation_id = ${conversations.id}
				AND ${liveMessages})`,
			updatedAt: sql<number>`GREATEST(${Date.now()}::bigint, ${conversations.updatedAt} + 1)`,
		})
		.where(
			and(
				eq(conversations.id, conversationId),
				eq(conversations.userId, userId),
				isNull(conversations.deletedAt),
			),
		);
}

/** Plan-named alias: recording usage is inseparable from persisting the row. */
export async function recordUsage(
	db: DbLike,
	input: PersistAssistantMessageInput,
): Promise<string> {
	return persistAssistantMessage(db, input);
}
