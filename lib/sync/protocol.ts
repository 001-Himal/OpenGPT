import { z } from "zod";

import type { ContentBlock } from "../blocks";
import type { Conversation, Message, Project, Settings } from "../../types/index";

/**
 * Shared sync wire protocol (Task 5 brief, normative): Zod schemas for the
 * push/pull bodies plus server-row -> client-row mappers. Imported by both
 * the server core/routes (`lib/server/sync.ts`, `app/api/sync/*`) and the
 * browser client (`lib/sync/client.ts`) — keep it free of server-only deps
 * (type-only imports only).
 *
 * Client row shapes = the `types/index.ts` shapes + `baseVersion` on push
 * (the client-known server version; 0/absent for never-synced inserts).
 * Timestamps are epoch-ms numbers; the server preserves client `createdAt`
 * on insert and stamps `updatedAt = Date.now()` on apply. Any client-sent
 * `userId` is ignored server-side — the session user id is authoritative.
 */

// Ids are client-generated "uuid-ish" strings — non-empty bounded strings
// (legacy local ids like "conv-1" must stay valid, so no strict uuid()).
const IdSchema = z.string().min(1).max(128);

// Sync fields are optional on push: writers supply them from cache rows,
// but the server defaults createdAt (insert) / updatedAt (always) itself.
const syncPushFields = {
	version: z.number().int().min(0).optional(),
	createdAt: z.number().finite().optional(),
	updatedAt: z.number().finite().optional(),
	deletedAt: z.number().finite().nullable().optional(),
	baseVersion: z.number().int().min(0).optional(),
};

export const ClientConversationSchema = z.object({
	id: IdSchema,
	userId: z.string().min(1).optional(),
	title: z.string(),
	projectId: z.string().nullable().optional(),
	providerId: z.string(),
	modelId: z.string(),
	systemInstruction: z.string().nullable().optional(),
	archivedAt: z.number().finite().nullable().optional(),
	pinned: z.boolean(),
	messageCount: z.number().int(),
	lastMessageAt: z.number().finite().nullable().optional(),
	...syncPushFields,
});

export const ClientMessageSchema = z.object({
	id: IdSchema,
	userId: z.string().min(1).optional(),
	conversationId: IdSchema,
	// Task 2 CHECK carryover, enforced at this boundary (brief case 5).
	role: z.enum(["user", "assistant", "system", "tool"]),
	// Brief: validate array only, store as-is jsonb (parseBlocks semantics
	// live at render time, not here).
	blocks: z
		.array(z.unknown())
		.transform((value) => value as unknown as ContentBlock[]),
	modelUsed: z.unknown().nullable().optional(),
	usage: z.unknown().nullable().optional(),
	editedFromId: z.string().nullable().optional(),
	attachments: z.unknown().nullable().optional(),
	...syncPushFields,
});

export const ClientProjectSchema = z.object({
	id: IdSchema,
	userId: z.string().min(1).optional(),
	name: z.string(),
	description: z.string().nullable().optional(),
	instructions: z.string().nullable().optional(),
	icon: z.string().nullable().optional(),
	color: z.string().nullable().optional(),
	...syncPushFields,
});

export const ClientSettingsSchema = z.object({
	// Settings PK is the owner user id; the server forces id = session user.
	id: IdSchema,
	theme: z.enum(["system", "light", "dark"]),
	customInstructions: z.string().nullable().optional(),
	enterToSend: z.boolean(),
	defaultProviderId: z.string().nullable().optional(),
	defaultModelId: z.string().nullable().optional(),
	paidModelsEnabled: z.boolean(),
	// No userId field on Settings (Task 2 fix) — server forces owner scope.
	version: z.number().int().min(0).optional(),
	createdAt: z.number().finite().optional(),
	updatedAt: z.number().finite().optional(),
	deletedAt: z.number().finite().nullable().optional(),
	baseVersion: z.number().int().min(0).optional(),
});

export const DeleteOpSchema = z.object({
	table: z.enum(["conversations", "messages", "projects"]),
	id: IdSchema,
	baseVersion: z.number().int().min(0),
});

export const PushBodySchema = z.object({
	upserts: z
		.object({
			conversations: z.array(ClientConversationSchema).optional(),
			messages: z.array(ClientMessageSchema).optional(),
			projects: z.array(ClientProjectSchema).optional(),
			settings: ClientSettingsSchema.nullable().optional(),
		})
		.optional(),
	deletes: z.array(DeleteOpSchema).optional(),
});

export const AppliedEntrySchema = z.object({
	table: z.enum(["conversations", "messages", "projects", "settings"]),
	id: IdSchema,
	version: z.number().int().min(0),
});

/** Conflict = skipped write; `serverRow` is the winning row in client shape. */
export const ConflictEntrySchema = z.object({
	table: AppliedEntrySchema.shape.table,
	id: IdSchema,
	serverRow: z.unknown(),
});

export const PushResultSchema = z.object({
	applied: z.array(AppliedEntrySchema),
	conflicts: z.array(ConflictEntrySchema),
});

export const PullResponseSchema = z.object({
	conversations: z.array(ClientConversationSchema),
	messages: z.array(ClientMessageSchema),
	projects: z.array(ClientProjectSchema),
	settings: ClientSettingsSchema.nullable(),
	serverTime: z.number().finite(),
});

// ---------------------------------------------------------------------------
// Inferred wire types. Push rows carry optional sync fields + baseVersion;
// pull rows always carry version/createdAt/updatedAt (server-stamped).
// The core accepts the loose (all-optional sync fields) inferred shapes and
// defaults anything missing; client cache rows use the strict types/ shapes.
// ---------------------------------------------------------------------------

export type ClientConversationPush = z.infer<typeof ClientConversationSchema>;
export type ClientMessagePush = z.infer<typeof ClientMessageSchema>;
export type ClientProjectPush = z.infer<typeof ClientProjectSchema>;
export type ClientSettingsPush = z.infer<typeof ClientSettingsSchema>;
export type DeleteOp = z.infer<typeof DeleteOpSchema>;
export type PushBody = z.infer<typeof PushBodySchema>;
export type AppliedEntry = z.infer<typeof AppliedEntrySchema>;
export type ConflictEntry = z.infer<typeof ConflictEntrySchema>;
export type PushResult = z.infer<typeof PushResultSchema>;
export type PullResponse = z.infer<typeof PullResponseSchema>;

/** Client-cache row shapes (server-stamped sync fields always present). */
export type ClientConversation = Conversation;
export type ClientMessage = Message;
export type ClientProject = Project;
export type ClientSettings = Settings;

// ---------------------------------------------------------------------------
// Server-row -> client-row mappers. Drizzle app rows are structurally the
// types/index.ts shapes (camelCase, epoch-ms numbers), so mapping is an
// explicit field pick that drops nothing and adds `baseVersion` handling
// to the caller (pull rows carry their server `version`; the next local
// edit's baseVersion is that version).
// ---------------------------------------------------------------------------

export function conversationToClient(row: Conversation): ClientConversation {
	return {
		id: row.id,
		userId: row.userId,
		title: row.title,
		projectId: row.projectId,
		providerId: row.providerId,
		modelId: row.modelId,
		systemInstruction: row.systemInstruction,
		archivedAt: row.archivedAt,
		pinned: row.pinned,
		messageCount: row.messageCount,
		lastMessageAt: row.lastMessageAt,
		version: row.version,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
		deletedAt: row.deletedAt,
	};
}

export function messageToClient(row: Message): ClientMessage {
	return {
		id: row.id,
		userId: row.userId,
		conversationId: row.conversationId,
		role: row.role,
		blocks: row.blocks,
		modelUsed: row.modelUsed,
		usage: row.usage,
		editedFromId: row.editedFromId,
		attachments: row.attachments,
		version: row.version,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
		deletedAt: row.deletedAt,
	};
}

export function projectToClient(row: Project): ClientProject {
	return {
		id: row.id,
		userId: row.userId,
		name: row.name,
		description: row.description,
		instructions: row.instructions,
		icon: row.icon,
		color: row.color,
		version: row.version,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
		deletedAt: row.deletedAt,
	};
}

/**
 * Drizzle `user_settings.theme` is a plain text column (wider than the
 * client union), so the mapper accepts the server row shape and narrows.
 */
export function settingsToClient(
	row: Omit<Settings, "theme"> & { theme: string },
): ClientSettings {
	return {
		id: row.id,
		theme: row.theme as Settings["theme"],
		customInstructions: row.customInstructions,
		enterToSend: row.enterToSend,
		defaultProviderId: row.defaultProviderId,
		defaultModelId: row.defaultModelId,
		paidModelsEnabled: row.paidModelsEnabled,
		version: row.version,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
		deletedAt: row.deletedAt,
	};
}
