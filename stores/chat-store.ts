import { create } from "zustand";

import { db } from "../lib/database/db";
import {
	cacheConversation,
	cacheMessage,
	deleteCachedConversation,
	enqueueOutbox,
	getCachedConversation,
	listCachedConversations,
	listCachedMessages,
} from "../lib/database/index";
import { fetchModels } from "../lib/models-client";
import { syncNow } from "../lib/sync/client";
import type { Conversation, Message } from "../types/index";
import { useAuthStore } from "./auth-store";
import { useSettingsStore } from "./settings-store";

/**
 * Cache-first chat store (Task 6 brief, R5/R6/R7).
 *
 * - Loads paint from the Dexie cache first, then `syncNow()` (R7: never a
 *   standalone flush) and re-read the cache into state.
 * - `sendMessage` appends an optimistic user row (client uuid, version 0)
 *   to state + Dexie WITHOUT an outbox entry, then POSTs /api/chat with
 *   `clientMessageId` = that uuid (R5: the route is the sole persister and
 *   reuses the id, so the pulled server row replaces the optimistic one
 *   with no duplicate). SSE `text-delta`s accumulate into `streaming`;
 *   `error` events stash `streamError` for the Task 8 banner. On stream
 *   end (incl. abort) it syncs and reloads from cache.
 * - Pre-stream fetch failure (offline) enqueues the user row (canonical
 *   Task 2 outbox shape, R6: entity "messages", entry.baseVersion 0) and
 *   attempts `syncNow()`; the message stays cached + queued. `queuedIds`
 *   mirrors Dexie outbox message ops for the UI chip/note, refreshed
 *   after enqueue, after every sync, and on `loadMessages`.
 * - HTTP discipline (final-review Issue 5): only network-throw or 5xx
 *   fall back to the outbox. A 4xx throws an `Error` carrying `.status`,
 *   enqueues nothing, and rename/archive/delete revert optimistic
 *   state from the pre-call cache snapshot.
 * - `regenerate` re-sends the preceding user turn with its EXISTING id
 *   (R5 idempotent reuse: no duplicate user row, fresh assistant row).
 *   `editUserMessage` appends a new user row (`editedFromId` set) and
 *   sends with the new id; the old branch remains (P1 acceptable).
 * - A user-initiated `stopStreaming()` with partial text that no pulled
 *   assistant row covers keeps the partial as a local assistant row
 *   (fresh uuid, enqueued so it syncs; a racing server copy can later
 *   duplicate it — accepted P1 edge, see task-6 report).
 *
 * No provider SDKs are imported — plain fetch only.
 */

export interface ChatStreamingState {
	conversationId: string;
	userMessageId: string;
	text: string;
}

export interface StreamErrorState {
	conversationId: string;
	code: string;
}

export interface SendMessageOptions {
	/** Reuse an existing user row id (regenerate); skips the optimistic append. */
	existingUserMessageId?: string;
}

export interface ChatStoreState {
	conversations: Conversation[];
	messagesById: Record<string, Message[]>;
	streaming: ChatStreamingState | null;
	streamError: StreamErrorState | null;
	/** Message ids with a pending outbox op (shown as "Queued" in UI). */
	queuedIds: string[];
	refreshQueued: () => Promise<void>;
	/** Flush+pull via the sync client, then reload cache into state. */
	syncNow: () => Promise<void>;
	loadConversations: () => Promise<void>;
	loadMessages: (conversationId: string) => Promise<void>;
	sendMessage: (
		conversationId: string,
		text: string,
		opts?: SendMessageOptions,
	) => Promise<void>;
	stopStreaming: () => void;
	regenerate: (assistantMessageId: string) => Promise<void>;
	editUserMessage: (messageId: string, newText: string) => Promise<void>;
	setConversationModel: (
		conversationId: string,
		providerId: string,
		modelId: string,
	) => Promise<void>;
	createConversation: (input?: {
		title?: string;
		providerId?: string;
		modelId?: string;
	}) => Promise<Conversation>;
	renameConversation: (id: string, title: string) => Promise<void>;
	archiveConversation: (id: string, archived: boolean) => Promise<void>;
	deleteConversation: (id: string) => Promise<void>;
}

/**
 * Resolve the (providerId, modelId) pair for a new conversation (Task 9):
 * explicit input -> settings defaults (when loaded) -> first enabled free
 * model -> first enabled model. Throws `Error("no_model_configured")`
 * when nothing is enabled (UI surfaces this as inline alert text).
 */
async function resolveConversationModel(input?: {
	providerId?: string;
	modelId?: string;
}): Promise<{ providerId: string; modelId: string }> {
	const settings = useSettingsStore.getState().settings;
	const providerId =
		input?.providerId || settings?.defaultProviderId || undefined;
	const modelId = input?.modelId || settings?.defaultModelId || undefined;
	if (providerId && modelId) return { providerId, modelId };

	let enabled: Awaited<ReturnType<typeof fetchModels>>["models"] = [];
	try {
		enabled = (await fetchModels()).models.filter((m) => m.enabled);
	} catch {
		enabled = [];
	}
	if (enabled.length === 0) throw new Error("no_model_configured");

	const pick = (
		list: typeof enabled,
	): { providerId: string; id: string } | undefined =>
		list.find((m) => m.isFree) ?? list[0];

	if (providerId) {
		const inProvider = pick(enabled.filter((m) => m.providerId === providerId));
		if (inProvider) {
			return { providerId: inProvider.providerId, modelId: inProvider.id };
		}
	}
	if (modelId) {
		const byId = enabled.find((m) => m.id === modelId);
		if (byId) return { providerId: byId.providerId, modelId: byId.id };
	}
	const chosen = pick(enabled)!;
	return { providerId: chosen.providerId, modelId: chosen.id };
}

/** Error carrying the HTTP status (4xx = caller/selection error, never queued). */
function httpStatusError(status: number, message: string): Error & { status: number } {
	const error = new Error(message) as Error & { status: number };
	error.status = status;
	return error;
}

function isClientHttpError(error: unknown): boolean {
	if (typeof error !== "object" || error === null || !("status" in error)) {
		return false;
	}
	const status = (error as { status: unknown }).status;
	return typeof status === "number" && status >= 400 && status < 500;
}

/** Parse a full conversation row from a JSON body, or null when unusable. */
async function parseConversationRow(
	res: Response,
): Promise<Conversation | null> {
	try {
		const data = (await res.json()) as Partial<Conversation>;
		if (
			typeof data.id === "string" &&
			typeof data.title === "string" &&
			typeof data.providerId === "string" &&
			typeof data.modelId === "string"
		) {
			return data as Conversation;
		}
	} catch {
		// fall through: caller keeps its optimistic row
	}
	return null;
}

// Module-level (not state) refs for the in-flight request, per brief.
let activeController: AbortController | null = null;
let activeReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
let userInitiatedStop = false;

function uuid(): string {
	return globalThis.crypto.randomUUID();
}

function sortMessages(rows: Message[]): Message[] {
	return [...rows].sort((a, b) => a.createdAt - b.createdAt);
}

/** Simple text extraction for regenerate (mirrors the chat route helper). */
function blocksToPlainText(message: Message): string {
	const parts: string[] = [];
	for (const block of message.blocks ?? []) {
		if (block.type === "text") parts.push(block.text);
		else if (block.type === "markdown") parts.push(block.markdown);
		else if (block.type === "code") parts.push(block.code);
	}
	return parts.join("\n");
}

interface PerformSendArgs {
	conversationId: string;
	text: string;
	clientMessageId: string;
	/** Create + append the optimistic user row (plain sendMessage). */
	appendUserMessage: boolean;
	/** The user row is not server-persisted yet; enqueue it on pre-stream failure. */
	enqueueOnFailure: boolean;
}

export const useChatStore = create<ChatStoreState>()((set, get) => {
	async function refreshQueued(): Promise<void> {
		const entries = await db.outbox.orderBy("seq").toArray();
		const ids = entries
			.filter(
				(e) =>
					e.entity === "messages" || (e.entity as string) === "message",
			)
			.map((e) => e.entityId);
		set({ queuedIds: [...new Set(ids)] });
	}

	async function syncNowAndRefresh(): Promise<void> {
		await syncNow();
		await refreshQueued();
	}

	async function refreshMessages(conversationId: string): Promise<Message[]> {
		const rows = await listCachedMessages(conversationId);
		set((s) => ({
			messagesById: { ...s.messagesById, [conversationId]: rows },
		}));
		return rows;
	}

	async function findMessage(messageId: string): Promise<Message | undefined> {
		for (const list of Object.values(get().messagesById)) {
			const hit = list.find((m) => m.id === messageId);
			if (hit) return hit;
		}
		return db.messages.get(messageId);
	}

	async function performSend(args: PerformSendArgs): Promise<void> {
		const { conversationId, text, clientMessageId } = args;
		let conversation =
			get().conversations.find((c) => c.id === conversationId) ??
			(await getCachedConversation(conversationId));
		if (!conversation) {
			set({ streamError: { conversationId, code: "not_found" } });
			return;
		}
		if (!get().conversations.some((c) => c.id === conversationId)) {
			set((s) => ({ conversations: [...s.conversations, conversation!] }));
		}
		conversation = conversation!;

		const preAssistantIds = new Set(
			(get().messagesById[conversationId] ?? [])
				.filter((m) => m.role === "assistant")
				.map((m) => m.id),
		);

		let userCreatedAt = Date.now();
		if (args.appendUserMessage) {
			const now = Date.now();
			userCreatedAt = now;
			const userRow: Message = {
				id: clientMessageId,
				userId: conversation.userId,
				conversationId,
				role: "user",
				blocks: [{ type: "text", text }],
				modelUsed: null,
				usage: null,
				editedFromId: null,
				attachments: null,
				version: 0,
				createdAt: now,
				updatedAt: now,
				deletedAt: null,
			};
			await cacheMessage(userRow);
			set((s) => {
				const existing = s.messagesById[conversationId] ?? [];
				if (existing.some((m) => m.id === userRow.id)) return s;
				return {
					messagesById: {
						...s.messagesById,
						[conversationId]: sortMessages([...existing, userRow]),
					},
				};
			});
		} else {
			const existingUser = await findMessage(clientMessageId);
			if (existingUser) userCreatedAt = existingUser.createdAt;
		}

		const enqueueUserRow = async (): Promise<void> => {
			if (!args.enqueueOnFailure) return;
			const row = await db.messages.get(clientMessageId);
			if (!row) return;
			await enqueueOutbox({
				entity: "messages",
				entityId: row.id,
				op: "upsert",
				payload: row,
				baseVersion: 0,
			});
			await refreshQueued();
		};

		const controller = new AbortController();
		activeController = controller;
		userInitiatedStop = false;
		let accumulated = "";
		let doneAssistantId: string | undefined;
		set({
			streaming: { conversationId, userMessageId: clientMessageId, text: "" },
			streamError: null,
		});

		let res: Response;
		try {
			res = await fetch("/api/chat", {
				method: "POST",
				credentials: "same-origin",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					conversationId,
					providerId: conversation.providerId,
					modelId: conversation.modelId,
					message: text,
					clientMessageId,
				}),
				signal: controller.signal,
			});
		} catch {
			// Pre-stream failure (offline network, or abort before the first
			// byte): the user row stays cached and queued for a later sync.
			set({ streaming: null });
			if (activeController === controller) activeController = null;
			await enqueueUserRow();
			await syncNowAndRefresh();
			return;
		}

		if (!res.ok) {
			let code = `http_${res.status}`;
			try {
				const data: unknown = await res.json();
				if (
					typeof data === "object" &&
					data !== null &&
					"error" in data &&
					typeof (data as { error: unknown }).error === "string"
				) {
					code = (data as { error: string }).error;
				}
			} catch {
				// keep http_<status>
			}
			set({
				streaming: null,
				streamError: { conversationId, code },
			});
			if (activeController === controller) activeController = null;
			await enqueueUserRow();
			await syncNowAndRefresh();
			return;
		}

		const handleEventBlock = (block: string): void => {
			const dataLines = block
				.split("\n")
				.filter((line) => line.startsWith("data:"))
				.map((line) => line.slice(5).trim());
			if (dataLines.length === 0) return;
			const raw = dataLines.join("\n");
			if (raw === "[DONE]") return;
			let event: {
				type?: string;
				text?: string;
				code?: string;
				userMessageId?: string;
				assistantMessageId?: string;
			};
			try {
				event = JSON.parse(raw) as typeof event;
			} catch {
				return;
			}
			switch (event.type) {
				case "text-delta":
					accumulated += event.text ?? "";
					set((s) =>
						s.streaming && s.streaming.conversationId === conversationId
							? { streaming: { ...s.streaming, text: accumulated } }
							: s,
					);
					break;
				case "error":
					set({
						streamError: {
							conversationId,
							code: event.code ?? "provider_error",
						},
					});
					break;
				case "done":
					doneAssistantId = event.assistantMessageId;
					break;
				default:
					break;
			}
		};

		if (res.body) {
			const reader = res.body.getReader();
			activeReader = reader;
			const decoder = new TextDecoder();
			let buffer = "";
			try {
				for (;;) {
					const { done, value } = await reader.read();
					if (done) break;
					buffer += decoder.decode(value, { stream: true });
					buffer = buffer.replace(/\r\n/g, "\n");
					let cut = buffer.indexOf("\n\n");
					while (cut >= 0) {
						handleEventBlock(buffer.slice(0, cut));
						buffer = buffer.slice(cut + 2);
						cut = buffer.indexOf("\n\n");
					}
				}
				buffer += decoder.decode();
				if (buffer.trim()) handleEventBlock(buffer);
			} catch {
				if (!controller.signal.aborted) {
					set({ streamError: { conversationId, code: "network_error" } });
				}
			} finally {
				if (activeReader === reader) activeReader = null;
				try {
					reader.releaseLock();
				} catch {
					// already released / cancelled
				}
			}
		}

		const wasUserStop = userInitiatedStop;
		userInitiatedStop = false;
		set({ streaming: null });
		if (activeController === controller) activeController = null;

		await syncNowAndRefresh();
		const reloaded = await refreshMessages(conversationId);
		const pulledAssistant = reloaded.some(
			(m) =>
				m.role === "assistant" &&
				(doneAssistantId
					? m.id === doneAssistantId
					: !preAssistantIds.has(m.id)),
		);

		if (accumulated.length > 0 && wasUserStop && !pulledAssistant) {
			const now = Math.max(Date.now(), userCreatedAt + 1);
			const partial: Message = {
				id: uuid(),
				userId: conversation.userId,
				conversationId,
				role: "assistant",
				blocks: [{ type: "text", text: accumulated }],
				modelUsed: {
					providerId: conversation.providerId,
					modelId: conversation.modelId,
				},
				usage: null,
				editedFromId: null,
				attachments: null,
				version: 0,
				createdAt: now,
				updatedAt: now,
				deletedAt: null,
			};
			await cacheMessage(partial);
			await refreshMessages(conversationId);
			await enqueueOutbox({
				entity: "messages",
				entityId: partial.id,
				op: "upsert",
				payload: partial,
				baseVersion: 0,
			});
			await syncNowAndRefresh();
			await refreshMessages(conversationId);
		}
	}

	return {
		conversations: [],
		messagesById: {},
		streaming: null,
		streamError: null,
		queuedIds: [],

		refreshQueued: async () => {
			await refreshQueued();
		},

		syncNow: async () => {
			await syncNow();
			await refreshQueued();
			set({ conversations: await listCachedConversations() });
			for (const conversationId of Object.keys(get().messagesById)) {
				await refreshMessages(conversationId);
			}
		},

		loadConversations: async () => {
			set({ conversations: await listCachedConversations() });
			await syncNowAndRefresh();
			set({ conversations: await listCachedConversations() });
		},

		loadMessages: async (conversationId: string) => {
			await refreshMessages(conversationId);
			await syncNowAndRefresh();
			await refreshMessages(conversationId);
		},

		sendMessage: async (conversationId, text, opts) => {
			const existingId = opts?.existingUserMessageId;
			await performSend({
				conversationId,
				text,
				clientMessageId: existingId ?? uuid(),
				appendUserMessage: !existingId,
				enqueueOnFailure: !existingId,
			});
		},

		stopStreaming: () => {
			userInitiatedStop = true;
			activeController?.abort();
			void activeReader?.cancel().catch(() => undefined);
		},

		regenerate: async (assistantMessageId: string) => {
			const assistant = await findMessage(assistantMessageId);
			if (!assistant) return;
			const conversationId = assistant.conversationId;
			let list = get().messagesById[conversationId];
			if (!list || list.length === 0) {
				list = await listCachedMessages(conversationId);
			}
			const idx = list.findIndex((m) => m.id === assistant.id);
			const before =
				idx >= 0
					? list.slice(0, idx)
					: list.filter((m) => m.createdAt <= assistant.createdAt);
			const preceding = [...before].reverse().find((m) => m.role === "user");
			if (!preceding) return;
			await performSend({
				conversationId,
				text: blocksToPlainText(preceding),
				clientMessageId: preceding.id,
				appendUserMessage: false,
				enqueueOnFailure: false,
			});
		},

		editUserMessage: async (messageId: string, newText: string) => {
			const old = await findMessage(messageId);
			if (!old) return;
			const now = Date.now();
			const row: Message = {
				id: uuid(),
				userId: old.userId,
				conversationId: old.conversationId,
				role: "user",
				blocks: [{ type: "text", text: newText }],
				modelUsed: null,
				usage: null,
				editedFromId: old.id,
				attachments: null,
				version: 0,
				createdAt: now,
				updatedAt: now,
				deletedAt: null,
			};
			await cacheMessage(row);
			set((s) => {
				const existing = s.messagesById[row.conversationId] ?? [];
				if (existing.some((m) => m.id === row.id)) return s;
				return {
					messagesById: {
						...s.messagesById,
						[row.conversationId]: sortMessages([...existing, row]),
					},
				};
			});
			await performSend({
				conversationId: row.conversationId,
				text: newText,
				clientMessageId: row.id,
				appendUserMessage: false,
				enqueueOnFailure: true,
			});
		},

		setConversationModel: async (conversationId, providerId, modelId) => {
			const prev =
				get().conversations.find((c) => c.id === conversationId) ??
				(await getCachedConversation(conversationId));
			if (!prev) return;
			const updated: Conversation = {
				...prev,
				providerId,
				modelId,
				updatedAt: Date.now(),
			};
			await cacheConversation(updated);
			set((s) => ({
				conversations: s.conversations.some((c) => c.id === conversationId)
					? s.conversations.map((c) =>
							c.id === conversationId ? updated : c,
						)
					: [...s.conversations, updated],
			}));
			await enqueueOutbox({
				entity: "conversations",
				entityId: conversationId,
				op: "upsert",
				payload: updated,
				baseVersion: prev.version,
			});
			await syncNowAndRefresh();
			set({ conversations: await listCachedConversations() });
		},

		createConversation: async (input) => {
			const { providerId, modelId } =
				await resolveConversationModel(input);
			const title =
				input?.title && input.title.trim() ? input.title : "New chat";

			try {
				const res = await fetch("/api/conversations", {
					method: "POST",
					credentials: "same-origin",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ title, providerId, modelId }),
				});
				if (!res.ok)
					throw httpStatusError(res.status, `create failed (${res.status})`);
				const row = await parseConversationRow(res);
				if (!row) throw new Error("create failed (invalid response)");
				await cacheConversation(row);
				set((s) => ({
					conversations: s.conversations.some((c) => c.id === row.id)
						? s.conversations.map((c) => (c.id === row.id ? row : c))
						: [row, ...s.conversations],
				}));
				return row;
			} catch (error) {
				// 4xx: server rejected the pair/body — surface it, queue nothing.
				if (isClientHttpError(error)) throw error;
				// Network/5xx failure: client-uuid row, cached + queued as a
				// canonical conversations upsert (baseVersion 0), then sync.
				const now = Date.now();
				const userId =
					useAuthStore.getState().user?.id ??
					useSettingsStore.getState().settings?.id ??
					get().conversations[0]?.userId ??
					"local";
				const row: Conversation = {
					id: uuid(),
					userId,
					title,
					projectId: null,
					providerId,
					modelId,
					systemInstruction: null,
					archivedAt: null,
					pinned: false,
					messageCount: 0,
					lastMessageAt: now,
					version: 0,
					createdAt: now,
					updatedAt: now,
					deletedAt: null,
				};
				await cacheConversation(row);
				set((s) => ({
					conversations: s.conversations.some((c) => c.id === row.id)
						? s.conversations
						: [row, ...s.conversations],
				}));
				await enqueueOutbox({
					entity: "conversations",
					entityId: row.id,
					op: "upsert",
					payload: row,
					baseVersion: 0,
				});
				await syncNowAndRefresh();
				return (await getCachedConversation(row.id)) ?? row;
			}
		},

		renameConversation: async (id, title) => {
			const prev =
				get().conversations.find((c) => c.id === id) ??
				(await getCachedConversation(id));
			if (!prev) return;
			const updated: Conversation = {
				...prev,
				title,
				updatedAt: Date.now(),
			};
			await cacheConversation(updated);
			set((s) => ({
				conversations: s.conversations.some((c) => c.id === id)
					? s.conversations.map((c) => (c.id === id ? updated : c))
					: [...s.conversations, updated],
			}));
			try {
				const res = await fetch(`/api/conversations/${id}`, {
					method: "PATCH",
					credentials: "same-origin",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ title }),
				});
				if (!res.ok)
					throw httpStatusError(res.status, `rename failed (${res.status})`);
				const row = await parseConversationRow(res);
				if (row && row.id === id) {
					await cacheConversation(row);
					set((s) => ({
						conversations: s.conversations.map((c) =>
							c.id === id ? row : c,
						),
					}));
				}
			} catch (error) {
				if (isClientHttpError(error)) {
					// 4xx: revert optimistic state from the pre-call snapshot.
					await cacheConversation(prev);
					set((s) => ({
						conversations: s.conversations.some((c) => c.id === id)
							? s.conversations.map((c) => (c.id === id ? prev : c))
							: [...s.conversations, prev],
					}));
					throw error;
				}
				await enqueueOutbox({
					entity: "conversations",
					entityId: id,
					op: "upsert",
					payload: updated,
					baseVersion: prev.version,
				});
				await syncNowAndRefresh();
				set({ conversations: await listCachedConversations() });
			}
		},

		archiveConversation: async (id, archived) => {
			const prev =
				get().conversations.find((c) => c.id === id) ??
				(await getCachedConversation(id));
			if (!prev) return;
			const now = Date.now();
			const archivedAt = archived ? now : null;
			const updated: Conversation = {
				...prev,
				archivedAt,
				updatedAt: now,
			};
			await cacheConversation(updated);
			set((s) => ({
				conversations: s.conversations.some((c) => c.id === id)
					? s.conversations.map((c) => (c.id === id ? updated : c))
					: [...s.conversations, updated],
			}));
			try {
				const res = await fetch(`/api/conversations/${id}`, {
					method: "PATCH",
					credentials: "same-origin",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ archivedAt }),
				});
				if (!res.ok)
					throw httpStatusError(res.status, `archive failed (${res.status})`);
				const row = await parseConversationRow(res);
				if (row && row.id === id) {
					await cacheConversation(row);
					set((s) => ({
						conversations: s.conversations.map((c) =>
							c.id === id ? row : c,
						),
					}));
				}
			} catch (error) {
				if (isClientHttpError(error)) {
					await cacheConversation(prev);
					set((s) => ({
						conversations: s.conversations.some((c) => c.id === id)
							? s.conversations.map((c) => (c.id === id ? prev : c))
							: [...s.conversations, prev],
					}));
					throw error;
				}
				await enqueueOutbox({
					entity: "conversations",
					entityId: id,
					op: "upsert",
					payload: updated,
					baseVersion: prev.version,
				});
				await syncNowAndRefresh();
				set({ conversations: await listCachedConversations() });
			}
		},

		deleteConversation: async (id) => {
			const prev =
				get().conversations.find((c) => c.id === id) ??
				(await getCachedConversation(id));
			const baseVersion = prev?.version ?? 0;
			// Snapshot cached messages so a 4xx revert can restore them;
			// on success/fallback the cascade purge below stands.
			const prevMessages =
				get().messagesById[id] ?? (await listCachedMessages(id));
			await deleteCachedConversation(id);
			// Cascade (Issue 2): purge this conversation's cached messages.
			await db.messages.where("conversationId").equals(id).delete();
			set((s) => {
				const messagesById = { ...s.messagesById };
				delete messagesById[id];
				return {
					conversations: s.conversations.filter((c) => c.id !== id),
					messagesById,
				};
			});
			try {
				const res = await fetch(`/api/conversations/${id}`, {
					method: "DELETE",
					credentials: "same-origin",
				});
				if (!res.ok)
					throw httpStatusError(res.status, `delete failed (${res.status})`);
			} catch (error) {
				if (isClientHttpError(error)) {
					// 4xx: restore conversation + messages from snapshot, queue nothing.
					if (prev) await cacheConversation(prev);
					for (const message of prevMessages) {
						await cacheMessage(message);
					}
					set((s) => ({
						conversations: prev
							? s.conversations.some((c) => c.id === id)
								? s.conversations.map((c) => (c.id === id ? prev : c))
								: [...s.conversations, prev]
							: s.conversations,
						messagesById: { ...s.messagesById, [id]: prevMessages },
					}));
					throw error;
				}
				await enqueueOutbox({
					entity: "conversations",
					entityId: id,
					op: "delete",
					payload: prev ?? { id, version: baseVersion },
					baseVersion,
				});
				await syncNowAndRefresh();
				set({ conversations: await listCachedConversations() });
			}
		},
	};
});
