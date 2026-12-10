import { randomUUID } from "node:crypto";

import { and, desc, eq, isNull } from "drizzle-orm";

import type { ContentBlock } from "@/lib/blocks";
import {
	getAdapter,
	listAllModels,
	type ChatMessageInput,
	type ProviderAdapter,
	type StreamEvent,
	type StreamUsage,
	ChatRequestBodySchema,
} from "@/lib/providers/index";
import { isConversationModelEnabled } from "@/lib/server/conversations";
import { createDb, type AppDb } from "@/lib/server/db/index";
import { conversations, messages } from "@/lib/server/db/schema";
import { requireUser, UnauthorizedError } from "@/lib/server/session";
import {
	persistAssistantMessage,
	touchConversationCounters,
} from "@/lib/server/usage";

export const runtime = "nodejs";

/**
 * POST /api/chat — provider-independent streaming chat (Task 4 brief).
 *
 * Flow: session auth (body userId NEVER trusted) → Zod validation →
 * conversation ownership check (404) → insert USER row first → load latest
 * ≤50 messages as context → stream provider events as SSE
 * (`data: <json>\n\n`) → persist the ASSISTANT row (partial text included,
 * `stopped` on abort) before closing the stream.
 *
 * A fallback to another free+configured model happens ONLY when the client
 * explicitly passes `allowFallback:true`, the primary failed before any
 * text delta with a retryable-ish code, and exactly once. There is never a
 * paid fallback in Phase 1. The `done` event then carries
 * `fallbackFrom=<original modelId>`.
 *
 * R5 (Task 6): a client-supplied `clientMessageId` is reused as the user
 * row id (existing row in this conversation+user is reused, not
 * re-inserted — regenerate stays idempotent), the assistant row is
 * persisted BEFORE the held-back `done` event is emitted, and that event
 * carries `userMessageId` (+ `assistantMessageId` when persisted).
 */

// Cached app DB (created lazily; `next build` must stay green with no env).
let cachedDb: AppDb | null = null;
function getDb(): AppDb | null {
	if (cachedDb) return cachedDb;
	const url = process.env.DATABASE_URL;
	if (!url) return null;
	cachedDb = createDb(url);
	return cachedDb;
}

// Task 6 context assembler replaces this placeholder properly.
const SYSTEM_PROMPT = "You are HIMAL AI, a helpful assistant.";

const FALLBACK_CODES = new Set([
	"rate_limited",
	"provider_error",
	"not_configured",
]);

function invalidRequest(): Response {
	return Response.json({ error: "invalid_request" }, { status: 400 });
}

/** Simple text extraction: text/markdown/code blocks joined by \n. */
function blocksToText(blocks: ContentBlock[]): string {
	const parts: string[] = [];
	for (const block of blocks) {
		if (block.type === "text") parts.push(block.text);
		else if (block.type === "markdown") parts.push(block.markdown);
		else if (block.type === "code") parts.push(block.code);
	}
	return parts.join("\n");
}

/** Next free+configured model (≠ excludeModelId), same provider first. */
function findFreeFallback(
	excludeModelId: string,
	preferredProviderId: string,
) {
	const candidates = listAllModels({ paidEnabled: false }).filter(
		(m) => m.isFree && m.enabled && m.id !== excludeModelId,
	);
	return (
		candidates.find((m) => m.providerId === preferredProviderId) ??
		candidates[0]
	);
}

export async function POST(req: Request): Promise<Response> {
	let user: Awaited<ReturnType<typeof requireUser>>;
	try {
		user = await requireUser();
	} catch (error) {
		if (error instanceof UnauthorizedError) {
			return Response.json({ error: "unauthorized" }, { status: 401 });
		}
		throw error;
	}

	const db = getDb();
	if (!db) {
		return Response.json({ error: "setup_required" }, { status: 503 });
	}

	let bodyUnknown: unknown;
	try {
		bodyUnknown = await req.json();
	} catch {
		return invalidRequest();
	}
	const parsed = ChatRequestBodySchema.safeParse(bodyUnknown);
	if (!parsed.success) return invalidRequest();
	const {
		conversationId,
		providerId,
		modelId,
		message,
		allowFallback,
		clientMessageId,
	} = parsed.data;

	let adapter: ProviderAdapter;
	try {
		adapter = getAdapter(providerId);
	} catch {
		// Error("unknown provider") → 400 per brief.
		return invalidRequest();
	}

	// Task 11 hardening item 1: load the caller's settings and require the
	// (providerId, modelId) pair to be enabled (provider key configured +
	// free, or paid opt-in) before any row is persisted or provider called.
	// With no keys configured every model is disabled, so chat correctly
	// rejects here instead of yielding a downstream not_configured stream.
	if (
		!(await isConversationModelEnabled(db, user.id, providerId, modelId))
	) {
		return Response.json({ error: "model_not_enabled" }, { status: 400 });
	}

	const conversationRows = await db
		.select({ id: conversations.id })
		.from(conversations)
		.where(
			and(
				eq(conversations.id, conversationId),
				eq(conversations.userId, user.id),
				isNull(conversations.deletedAt),
			),
		)
		.limit(1);
	if (conversationRows.length === 0) {
		return Response.json({ error: "not_found" }, { status: 404 });
	}

	// Insert the USER row first — before any provider call. R5 (Task 6):
	// when the client supplied `clientMessageId` and a row with that id
	// already exists in this conversation+user (e.g. regenerate re-sends
	// the same user turn), REUSE it — skip the insert; the context load
	// below reads the existing row's text either way. Otherwise insert
	// with that id so the client's optimistic cache row IS the server row.
	const userMessageId = clientMessageId ?? randomUUID();
	let reuseExistingUser = false;
	if (clientMessageId) {
		const existingUser = await db
			.select({ id: messages.id })
			.from(messages)
			.where(
				and(
					eq(messages.id, clientMessageId),
					eq(messages.conversationId, conversationId),
					eq(messages.userId, user.id),
					isNull(messages.deletedAt),
				),
			)
			.limit(1);
		reuseExistingUser = existingUser.length > 0;
	}
	if (!reuseExistingUser) {
		const now = Date.now();
		await db.insert(messages).values({
			id: userMessageId,
			userId: user.id,
			conversationId,
			role: "user",
			blocks: [{ type: "text", text: message }],
			modelUsed: null,
			usage: null,
			editedFromId: null,
			attachments: null,
			version: 1,
			createdAt: now,
			updatedAt: now,
			deletedAt: null,
		});
	}

	// Task 9 counters drive-by: keep messageCount/lastMessageAt in sync
	// after the USER insert (and again after the assistant persist below).
	// A counter failure must never fail the chat itself.
	try {
		await touchConversationCounters(db, user.id, conversationId);
	} catch (error) {
		console.error("chat route: failed to touch conversation counters", error);
	}

	// Context: latest ≤50 messages (incl. just-inserted), ordered asc.
	const recentDesc = await db
		.select({ role: messages.role, blocks: messages.blocks })
		.from(messages)
		.where(
			and(
				eq(messages.conversationId, conversationId),
				eq(messages.userId, user.id),
				isNull(messages.deletedAt),
			),
		)
		.orderBy(desc(messages.createdAt))
		.limit(50);
	const recent = [...recentDesc].reverse();

	const context: ChatMessageInput[] = [
		{ role: "system", content: SYSTEM_PROMPT },
	];
	for (const row of recent) {
		if (row.role !== "user" && row.role !== "assistant") continue;
		const text = blocksToText(row.blocks);
		if (text) context.push({ role: row.role, content: text });
	}

	const encoder = new TextEncoder();
	let activeAdapter = adapter;
	let activeProviderId = providerId;
	let activeModelId = modelId;
	let fallbackFrom: string | undefined;
	let fallbackUsed = false;
	let accumulated = "";
	let latestUsage: StreamUsage | undefined;
	// R5: the adapter's `done` is held back until the assistant row is
	// persisted (in `finally`) so the emitted event can carry the real
	// `userMessageId`/`assistantMessageId` instead of adapter placeholders.
	let pendingDone: Extract<StreamEvent, { type: "done" }> | undefined;

	const stream = new ReadableStream<Uint8Array>({
		async start(controller) {
			const emit = (event: StreamEvent): void => {
				try {
					controller.enqueue(
						encoder.encode(`data: ${JSON.stringify(event)}\n\n`),
					);
				} catch {
					// Client disconnected; req.signal abort handling below
					// still persists any partial text.
				}
			};

			try {
				// Attempt loop: at most two attempts (primary + one fallback).
				for (;;) {
					let attemptError:
						| Extract<StreamEvent, { type: "error" }>
						| undefined;
					let sawDelta = false;

					try {
						for await (const event of activeAdapter.streamChat({
							modelId: activeModelId,
							messages: context,
							signal: req.signal,
						})) {
							if (
								event.type === "error" &&
								!sawDelta &&
								allowFallback &&
								!fallbackUsed &&
								FALLBACK_CODES.has(event.code)
							) {
								// Pre-delta failure: hold the error back and
								// try the free fallback instead of emitting it.
								attemptError = event;
								break;
							}
							switch (event.type) {
								case "text-delta":
									sawDelta = true;
									accumulated += event.text;
									emit(event);
									break;
								case "usage":
									latestUsage = event.usage;
									emit(event);
									break;
								case "done":
									if (event.usage) latestUsage = event.usage;
									pendingDone = event;
									break;
								case "error":
									emit(event);
									break;
							}
							if (event.type === "error") break;
						}
					} catch {
						// Adapters contractually never throw; stay defensive.
						if (!req.signal.aborted) {
							attemptError = {
								type: "error",
								code: "provider_error",
								message: "Provider request failed.",
							};
						}
					}

					if (!attemptError) break;

					if (!sawDelta && allowFallback && !fallbackUsed) {
						const fallback = findFreeFallback(modelId, activeProviderId);
						if (fallback) {
							let fallbackAdapter: ProviderAdapter;
							try {
								fallbackAdapter = getAdapter(fallback.providerId);
							} catch {
								emit(attemptError);
								break;
							}
							fallbackUsed = true;
							fallbackFrom = modelId;
							activeAdapter = fallbackAdapter;
							activeProviderId = fallback.providerId;
							activeModelId = fallback.id;
							continue;
						}
					}

					emit(attemptError);
					break;
				}
			} finally {
				// Persist after the stream loop ends but before closing, so a
				// normal completion / partial / aborted generation is stored.
				// Pre-delta errors (incl. 429) leave accumulated empty → no row.
				let assistantMessageId: string | undefined;
				if (accumulated.length > 0) {
					try {
						assistantMessageId = randomUUID();
						await persistAssistantMessage(db, {
							id: assistantMessageId,
							userId: user.id,
							conversationId,
							modelId: activeModelId,
							providerId: activeProviderId,
							text: accumulated,
							usage: latestUsage ?? null,
							stopped: req.signal.aborted,
						});
					} catch (error) {
						assistantMessageId = undefined;
						console.error(
							"chat route: failed to persist assistant message",
							error,
						);
					}
				}
				// Task 9 counters (after assistant persist): recount incl.
				// the assistant row just written; never blocks stream close.
				try {
					await touchConversationCounters(db, user.id, conversationId);
				} catch (error) {
					console.error(
						"chat route: failed to touch conversation counters",
						error,
					);
				}
				if (pendingDone) {
					emit({
						...pendingDone,
						...(fallbackFrom ? { fallbackFrom } : {}),
						userMessageId,
						...(assistantMessageId ? { assistantMessageId } : {}),
					});
				}
				try {
					controller.close();
				} catch {
					// Already closed by a disconnect.
				}
			}
		},
	});

	return new Response(stream, {
		headers: {
			"content-type": "text/event-stream",
			"cache-control": "no-cache, no-transform",
		},
	});
}
