import {
	bigint,
	boolean,
	index,
	integer,
	jsonb,
	pgTable,
	real,
	text,
	timestamp,
} from "drizzle-orm/pg-core";
import type { AttachmentRef, MessageUsage, ModelUsed } from "../../../types/index";
import type { ContentBlock } from "../../blocks";

/**
 * HIMAL AI server schema (Neon Postgres source of truth, prd.md §4.1/§6).
 *
 * - Auth core tables (`user`, `session`, `account`, `verification`) hand-match
 *   the installed better-auth 1.7.30 Drizzle adapter expectations: singular
 *   table names, camelCase TS properties, snake_case column names, text ids,
 *   `timestamp` date columns. Task 3 wires
 *   `drizzleAdapter(db, { provider: "pg", schema: { user, session, account, verification, ... } })`.
 * - App tables: client-generated text `id` PK, `user_id` FK -> user.id,
 *   `version` (server-incremented, default 1), epoch-ms `created_at` /
 *   `updated_at` / nullable `deleted_at` tombstone. Every server query must
 *   scope by the session user id — never trust a client-supplied userId.
 * - `user_settings.id` IS the user id (one row per user).
 * - No provider API-key columns anywhere: keys are server env only.
 */

const syncColumns = () => ({
	version: integer("version").default(1).notNull(),
	createdAt: bigint("created_at", { mode: "number" }).notNull(),
	updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
	deletedAt: bigint("deleted_at", { mode: "number" }),
});

// ---------------------------------------------------------------------------
// Better Auth core (better-auth 1.7.30, @better-auth/core getAuthTables shape)
// ---------------------------------------------------------------------------

export const user = pgTable("user", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	email: text("email").notNull().unique(),
	emailVerified: boolean("email_verified").default(false).notNull(),
	image: text("image"),
	createdAt: timestamp("created_at").defaultNow().notNull(),
	updatedAt: timestamp("updated_at")
		.defaultNow()
		.notNull()
		.$onUpdate(() => new Date()),
});

export const session = pgTable(
	"session",
	{
		id: text("id").primaryKey(),
		expiresAt: timestamp("expires_at").notNull(),
		token: text("token").notNull().unique(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at")
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
		ipAddress: text("ip_address"),
		userAgent: text("user_agent"),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
	},
	(table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = pgTable(
	"account",
	{
		id: text("id").primaryKey(),
		accountId: text("account_id").notNull(),
		providerId: text("provider_id").notNull(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		accessToken: text("access_token"),
		refreshToken: text("refresh_token"),
		idToken: text("id_token"),
		accessTokenExpiresAt: timestamp("access_token_expires_at"),
		refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
		scope: text("scope"),
		password: text("password"),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at")
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = pgTable(
	"verification",
	{
		id: text("id").primaryKey(),
		identifier: text("identifier").notNull(),
		value: text("value").notNull(),
		expiresAt: timestamp("expires_at").notNull(),
		createdAt: timestamp("created_at").defaultNow().notNull(),
		updatedAt: timestamp("updated_at")
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => [index("verification_identifier_idx").on(table.identifier)],
);

// ---------------------------------------------------------------------------
// App tables
// ---------------------------------------------------------------------------

export const projects = pgTable(
	"projects",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		name: text("name").notNull(),
		description: text("description"),
		instructions: text("instructions"),
		icon: text("icon"),
		color: text("color"),
		...syncColumns(),
	},
	(table) => [index("projects_user_id_idx").on(table.userId)],
);

export const conversations = pgTable(
	"conversations",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		title: text("title").notNull(),
		projectId: text("project_id").references(() => projects.id, {
			onDelete: "set null",
		}),
		providerId: text("provider_id").notNull(),
		modelId: text("model_id").notNull(),
		systemInstruction: text("system_instruction"),
		archivedAt: bigint("archived_at", { mode: "number" }),
		pinned: boolean("pinned").default(false).notNull(),
		messageCount: integer("message_count").default(0).notNull(),
		lastMessageAt: bigint("last_message_at", { mode: "number" }),
		...syncColumns(),
	},
	(table) => [
		index("conversations_user_id_idx").on(table.userId),
		index("conversations_user_updated_idx").on(table.userId, table.updatedAt),
	],
);

export const messages = pgTable(
	"messages",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		role: text("role", {
			enum: ["user", "assistant", "system", "tool"],
		}).notNull(),
		blocks: jsonb("blocks").$type<ContentBlock[]>().notNull(),
		modelUsed: jsonb("model_used").$type<ModelUsed>(),
		usage: jsonb("usage").$type<MessageUsage>(),
		editedFromId: text("edited_from_id"),
		attachments: jsonb("attachments").$type<AttachmentRef[]>(),
		...syncColumns(),
	},
	(table) => [
		index("messages_user_id_idx").on(table.userId),
		index("messages_conversation_id_idx").on(table.conversationId),
		index("messages_user_updated_idx").on(table.userId, table.updatedAt),
	],
);

export const memories = pgTable(
	"memories",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		layer: text("layer", {
			enum: ["profile", "episodic", "knowledge", "project"],
		}).notNull(),
		kind: text("kind").notNull(),
		subject: text("subject").notNull(),
		content: text("content").notNull(),
		confidence: real("confidence"),
		sourceConversationId: text("source_conversation_id").references(
			() => conversations.id,
			{ onDelete: "set null" },
		),
		metadata: jsonb("metadata").$type<Record<string, unknown>>(),
		...syncColumns(),
	},
	(table) => [index("memories_user_id_idx").on(table.userId)],
);

export const memorySources = pgTable(
	"memory_sources",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		memoryId: text("memory_id")
			.notNull()
			.references(() => memories.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id")
			.notNull()
			.references(() => conversations.id, { onDelete: "cascade" }),
		messageId: text("message_id").references(() => messages.id, {
			onDelete: "set null",
		}),
		excerpt: text("excerpt"),
		...syncColumns(),
	},
	(table) => [
		index("memory_sources_user_id_idx").on(table.userId),
		index("memory_sources_memory_id_idx").on(table.memoryId),
	],
);

export const attachments = pgTable(
	"attachments",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		conversationId: text("conversation_id").references(() => conversations.id, {
			onDelete: "cascade",
		}),
		messageId: text("message_id").references(() => messages.id, {
			onDelete: "cascade",
		}),
		name: text("name").notNull(),
		mimeType: text("mime_type").notNull(),
		sizeBytes: integer("size_bytes").notNull(),
		kind: text("kind", {
			enum: ["image", "document", "text", "code", "other"],
		}).notNull(),
		storageKey: text("storage_key"),
		r2Url: text("r2_url"),
		...syncColumns(),
	},
	(table) => [index("attachments_user_id_idx").on(table.userId)],
);

export const userSettings = pgTable("user_settings", {
	// One row per user: the PK is the user id itself (id === user_id).
	id: text("id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	theme: text("theme").default("system").notNull(),
	customInstructions: text("custom_instructions"),
	enterToSend: boolean("enter_to_send").default(true).notNull(),
	defaultProviderId: text("default_provider_id"),
	defaultModelId: text("default_model_id"),
	paidModelsEnabled: boolean("paid_models_enabled").default(false).notNull(),
	...syncColumns(),
});

export const providerConfigs = pgTable(
	"provider_configs",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		kind: text("kind", {
			enum: ["openai-compatible", "opencode", "local"],
		}).notNull(),
		name: text("name").notNull(),
		baseUrl: text("base_url"),
		enabled: boolean("enabled").default(true).notNull(),
		...syncColumns(),
	},
	(table) => [index("provider_configs_user_id_idx").on(table.userId)],
);
