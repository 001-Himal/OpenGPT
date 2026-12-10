import { randomUUID } from "node:crypto";

import type { DbLike } from "./db/index";
import { messages } from "./db/schema";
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

/** Plan-named alias: recording usage is inseparable from persisting the row. */
export async function recordUsage(
	db: DbLike,
	input: PersistAssistantMessageInput,
): Promise<string> {
	return persistAssistantMessage(db, input);
}
