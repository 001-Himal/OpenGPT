import Dexie, { type Table } from "dexie";
import type {
	Conversation,
	Memory,
	Message,
	Project,
	Settings,
} from "../../types/index";

/**
 * Dexie v1 cache (prd.md §4.1/§6): per-device mirror of the server app
 * tables (same ids/epoch-ms fields as the server rows in types/index.ts)
 * plus the sync `outbox` and a `meta` key/value table. Neon is the source
 * of truth; this cache only paints fast, works offline, and queues writes.
 *
 * Server `user_settings` is mirrored as the `settings` table
 * (Settings.id is the owner user id; no separate userId field).
 * Meta keys include `lastPulledAt` (epoch ms of the last successful
 * sync pull, written by Task 5).
 */

export type OutboxEntity =
	| "conversations"
	| "messages"
	| "projects"
	| "settings"
	| "memories";

export type OutboxOp = "upsert" | "delete";

export interface OutboxEntry {
	seq?: number;
	entity: OutboxEntity;
	entityId: string;
	op: OutboxOp;
	/** Full row payload to push (server camelCase row shape). */
	payload: unknown;
	/** Row version the write is based on; absent/null for inserts. */
	baseVersion?: number | null;
	createdAt: number;
}

export interface EnqueueOutboxInput {
	entity: OutboxEntity;
	entityId: string;
	op?: OutboxOp;
	payload: unknown;
	baseVersion?: number | null;
	createdAt?: number;
}

export interface MetaEntry {
	key: string;
	value: unknown;
}

export class HimalDb extends Dexie {
	conversations!: Table<Conversation, string>;
	messages!: Table<Message, string>;
	projects!: Table<Project, string>;
	settings!: Table<Settings, string>;
	memories!: Table<Memory, string>;
	outbox!: Table<OutboxEntry, number>;
	meta!: Table<MetaEntry, string>;

	constructor(name = "himal-ai") {
		super(name);
		this.version(1).stores({
			conversations: "id, projectId, userId, updatedAt, lastMessageAt, title",
			messages: "id, conversationId, userId, createdAt, updatedAt",
			projects: "id, userId, updatedAt",
			settings: "id",
			memories: "id, userId, layer, updatedAt",
			outbox: "++seq, entity, entityId, createdAt",
			meta: "key",
		});
	}
}

export const db = new HimalDb();
