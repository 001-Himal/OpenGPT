import type { ContentBlock } from "../lib/blocks";

/**
 * Shared app types mirroring the server schema rows (lib/server/db/schema.ts)
 * and the Dexie cache mirror (lib/database/db.ts), camelCase in TS.
 *
 * App-table timestamps are epoch milliseconds (number), per prd.md §6:
 * `createdAt`/`updatedAt`/`deletedAt` (deletedAt null = live row, non-null
 * = sync tombstone). `version` is server-incremented on every write.
 */

export type ProviderKind = "openai-compatible" | "opencode" | "local";

export type MessageRole = "user" | "assistant" | "system" | "tool";

export type MemoryLayer = "profile" | "episodic" | "knowledge" | "project";

export type AttachmentKind = "image" | "document" | "text" | "code" | "other";

/** Reference stored on a message (prd.md §6); bytes live in R2 / Dexie files. */
export interface AttachmentRef {
	fileId: string;
	name: string;
	mimeType: string;
	sizeBytes: number;
	kind: AttachmentKind;
}

/** Provider/model that produced an assistant message (messages.model_used). */
export interface ModelUsed {
	providerId: string;
	modelId: string;
}

/** Per-message provider usage (messages.usage), logged for $0 quota visibility. */
export interface MessageUsage {
	promptTokens?: number;
	completionTokens?: number;
	costUsd?: number;
	[key: string]: unknown;
}

interface SyncFields {
	version: number;
	createdAt: number;
	updatedAt: number;
	deletedAt: number | null;
}

export interface Conversation extends SyncFields {
	id: string;
	userId: string;
	title: string;
	projectId: string | null;
	providerId: string;
	modelId: string;
	systemInstruction: string | null;
	archivedAt: number | null;
	pinned: boolean;
	messageCount: number;
	lastMessageAt: number | null;
}

export interface Message extends SyncFields {
	id: string;
	userId: string;
	conversationId: string;
	role: MessageRole;
	blocks: ContentBlock[];
	modelUsed: ModelUsed | null;
	usage: MessageUsage | null;
	editedFromId: string | null;
	attachments: AttachmentRef[] | null;
}

export interface Project extends SyncFields {
	id: string;
	userId: string;
	name: string;
	description: string | null;
	instructions: string | null;
	icon: string | null;
	color: string | null;
}

export interface Memory extends SyncFields {
	id: string;
	userId: string;
	layer: MemoryLayer;
	kind: string;
	subject: string;
	content: string;
	confidence: number | null;
	sourceConversationId: string | null;
	metadata: Record<string, unknown> | null;
}

export interface MemorySource extends SyncFields {
	id: string;
	userId: string;
	memoryId: string;
	conversationId: string;
	messageId: string | null;
	excerpt: string | null;
}

/** Server attachment metadata row (bytes in R2; storageKey/r2Url null in P1). */
export interface Attachment extends SyncFields {
	id: string;
	userId: string;
	conversationId: string | null;
	messageId: string | null;
	name: string;
	mimeType: string;
	sizeBytes: number;
	kind: AttachmentKind;
	storageKey: string | null;
	r2Url: string | null;
}

/**
 * Single settings row per user. Server PK `id` IS the user id
 * (id === userId invariant); `userId` mirrors it for app-level shapes.
 */
export interface Settings extends SyncFields {
	id: string;
	userId: string;
	theme: "system" | "light" | "dark";
	customInstructions: string | null;
	enterToSend: boolean;
	defaultProviderId: string | null;
	defaultModelId: string | null;
	paidModelsEnabled: boolean;
}

/** Non-secret provider config only — provider keys are server env, never DB. */
export interface ProviderConfig extends SyncFields {
	id: string;
	userId: string;
	kind: ProviderKind;
	name: string;
	baseUrl: string | null;
	enabled: boolean;
}

export type { ContentBlock } from "../lib/blocks";
