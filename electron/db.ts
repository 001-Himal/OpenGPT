import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
	normalizeAssistantPrefs,
	type AssistantPrefs,
} from "../src/lib/assistant-prefs";
import type {
	BrainCategory,
	BrainEntry,
	BrainEntryType,
	ConversationSummaryItem,
} from "../src/types/index";

export type RagSourceType =
	| "project_file"
	| "chat_attachment"
	| "memory"
	| "message"
	| "brain_entry"
	| "chat_message";

export interface DbProjectFile {
	id: string;
	projectId: string;
	name: string;
	mimeType: string;
	sizeBytes: number;
	kind: string;
	storagePath: string;
	extractedText: string;
	createdAt: number;
}

export interface RagHit {
	chunkId: string;
	sourceType: RagSourceType;
	projectId: string | null;
	conversationId: string | null;
	fileId: string | null;
	title: string;
	snippet: string;
	content: string;
	score: number;
}

export interface DbProject {
	id: string;
	userId: string;
	name: string;
	description: string | null;
	instructions: string | null;
	folderPath: string | null;
	icon: string | null;
	color: string | null;
	version: number;
	createdAt: number;
	updatedAt: number;
	deletedAt: number | null;
}

export interface DbConversation {
	id: string;
	userId: string;
	title: string;
	projectId: string | null;
	providerId: string;
	modelId: string;
	agentMode: "chat" | "workspace";
	systemInstruction: string | null;
	archivedAt: number | null;
	pinned: boolean;
	messageCount: number;
	lastMessageAt: number | null;
	version: number;
	createdAt: number;
	updatedAt: number;
	deletedAt: number | null;
}

export interface DbMessage {
	id: string;
	userId: string;
	conversationId: string;
	role: "user" | "assistant" | "system" | "tool";
	blocks: unknown[];
	modelUsed: { providerId: string; modelId: string } | null;
	usage: Record<string, unknown> | null;
	editedFromId: string | null;
	attachments: unknown[] | null;
	version: number;
	createdAt: number;
	updatedAt: number;
	deletedAt: number | null;
}

export interface DbMemory {
	id: string;
	userId: string;
	layer: "profile" | "episodic" | "knowledge" | "project";
	kind: string;
	subject: string;
	content: string;
	confidence: number | null;
	sourceConversationId: string | null;
	metadata: Record<string, unknown> | null;
	version: number;
	createdAt: number;
	updatedAt: number;
	deletedAt: number | null;
}

export interface DbStudyMastery {
	id: string;
	topic: string;
	questionKey: string;
	correctCount: number;
	wrongCount: number;
	streak: number;
	easeFactor: number;
	intervalDays: number;
	nextReviewAt: number;
	lastReviewedAt: number;
	conversationId: string | null;
	createdAt: number;
	updatedAt: number;
}

export interface DbSettings {
	id: string;
	theme: "system" | "light" | "dark" | "oled";
	customInstructions: string | null;
	enterToSend: boolean;
	defaultProviderId: string | null;
	defaultModelId: string | null;
	paidModelsEnabled: boolean;
	opencodeUrl: string | null;
	speechVoice: string | null;
	blacklistedModels: string[];
	autoRouterEnabled: boolean;
	autoSwitchTimeoutSec: number;
	assistantPrefs: AssistantPrefs;
	version: number;
	createdAt: number;
	updatedAt: number;
	deletedAt: number | null;
}

export function isModelBlacklisted(
	blacklist: string[] | undefined,
	providerId: string,
	modelId: string,
): boolean {
	if (!blacklist || blacklist.length === 0) return false;
	const fullKey = `${providerId}:${modelId}`;
	return blacklist.includes(fullKey) || blacklist.includes(modelId);
}

export class LocalDatabase {
	readonly db: DatabaseSync;

	constructor(dataDir: string) {
		mkdirSync(dataDir, { recursive: true });
		const dbPath = join(dataDir, "himal.db");
		this.db = new DatabaseSync(dbPath);
		this.db.exec("PRAGMA journal_mode = WAL;");
		this.db.exec("PRAGMA foreign_keys = ON;");
		this.migrate();
	}

	private migrate(): void {
		this.db.exec(`
			CREATE TABLE IF NOT EXISTS projects (
				id TEXT PRIMARY KEY,
				name TEXT NOT NULL,
				description TEXT,
				instructions TEXT,
				folder_path TEXT,
				color TEXT,
				created_at INTEGER NOT NULL,
				updated_at INTEGER NOT NULL
			);

			CREATE TABLE IF NOT EXISTS conversations (
				id TEXT PRIMARY KEY,
				title TEXT NOT NULL,
				project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
				provider_id TEXT NOT NULL,
				model_id TEXT NOT NULL,
				agent_mode TEXT DEFAULT 'chat' NOT NULL,
				system_instruction TEXT,
				pinned INTEGER DEFAULT 0 NOT NULL,
				archived_at INTEGER,
				message_count INTEGER DEFAULT 0 NOT NULL,
				last_message_at INTEGER,
				created_at INTEGER NOT NULL,
				updated_at INTEGER NOT NULL
			);

			CREATE TABLE IF NOT EXISTS messages (
				id TEXT PRIMARY KEY,
				conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
				role TEXT NOT NULL,
				blocks_json TEXT NOT NULL,
				model_used_json TEXT,
				usage_json TEXT,
				edited_from_id TEXT,
				attachments_json TEXT,
				created_at INTEGER NOT NULL,
				updated_at INTEGER NOT NULL
			);

			CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);

			CREATE TABLE IF NOT EXISTS memories (
				id TEXT PRIMARY KEY,
				layer TEXT NOT NULL,
				subject TEXT NOT NULL,
				content TEXT NOT NULL,
				source_conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
				created_at INTEGER NOT NULL,
				updated_at INTEGER NOT NULL
			);

			CREATE TABLE IF NOT EXISTS settings (
				id TEXT PRIMARY KEY,
				theme TEXT DEFAULT 'dark' NOT NULL,
				custom_instructions TEXT,
				enter_to_send INTEGER DEFAULT 1 NOT NULL,
				default_provider_id TEXT,
				default_model_id TEXT,
				paid_models_enabled INTEGER DEFAULT 0 NOT NULL,
				opencode_url TEXT,
				speech_voice TEXT,
				blacklisted_models_json TEXT DEFAULT '[]' NOT NULL,
				auto_router_enabled INTEGER DEFAULT 1 NOT NULL,
				auto_switch_timeout_sec INTEGER DEFAULT 10 NOT NULL,
				assistant_prefs_json TEXT DEFAULT '{}' NOT NULL,
				created_at INTEGER NOT NULL,
				updated_at INTEGER NOT NULL
			);

			CREATE TABLE IF NOT EXISTS project_files (
				id TEXT PRIMARY KEY,
				project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
				name TEXT NOT NULL,
				mime_type TEXT NOT NULL,
				size_bytes INTEGER NOT NULL,
				kind TEXT NOT NULL,
				storage_path TEXT NOT NULL,
				extracted_text TEXT DEFAULT '' NOT NULL,
				created_at INTEGER NOT NULL
			);

			CREATE INDEX IF NOT EXISTS idx_project_files_proj ON project_files(project_id, created_at DESC);

			CREATE TABLE IF NOT EXISTS rag_chunks (
				id TEXT PRIMARY KEY,
				source_type TEXT NOT NULL,
				project_id TEXT,
				conversation_id TEXT,
				file_id TEXT,
				title TEXT NOT NULL,
				chunk_index INTEGER NOT NULL,
				content TEXT NOT NULL,
				embedding_json TEXT,
				created_at INTEGER NOT NULL
			);

			CREATE INDEX IF NOT EXISTS idx_rag_chunks_file ON rag_chunks(file_id);
			CREATE INDEX IF NOT EXISTS idx_rag_chunks_proj ON rag_chunks(project_id);

			CREATE VIRTUAL TABLE IF NOT EXISTS rag_chunks_fts USING fts5(
				chunk_id UNINDEXED,
				source_type UNINDEXED,
				project_id UNINDEXED,
				conversation_id UNINDEXED,
				title,
				content
			);

			CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
				message_id UNINDEXED,
				conversation_id UNINDEXED,
				content
			);

			CREATE TABLE IF NOT EXISTS brain_categories (
				id TEXT PRIMARY KEY,
				slug TEXT NOT NULL,
				name TEXT NOT NULL,
				parent_id TEXT REFERENCES brain_categories(id) ON DELETE CASCADE,
				path TEXT UNIQUE NOT NULL,
				color TEXT,
				description TEXT,
				sort_order INTEGER DEFAULT 0 NOT NULL,
				created_at INTEGER NOT NULL,
				updated_at INTEGER NOT NULL
			);

			CREATE INDEX IF NOT EXISTS idx_brain_cat_parent ON brain_categories(parent_id, sort_order);

			CREATE TABLE IF NOT EXISTS brain_entries (
				id TEXT PRIMARY KEY,
				category_id TEXT NOT NULL REFERENCES brain_categories(id) ON DELETE CASCADE,
				category_path TEXT NOT NULL,
				topic_key TEXT NOT NULL,
				title TEXT NOT NULL,
				content TEXT NOT NULL,
				entry_type TEXT DEFAULT 'fact' NOT NULL,
				status TEXT DEFAULT 'active' NOT NULL,
				supersedes_id TEXT,
				event_date TEXT NOT NULL,
				event_time TEXT NOT NULL,
				source_conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
				source_excerpt TEXT,
				created_at INTEGER NOT NULL,
				updated_at INTEGER NOT NULL
			);

			CREATE INDEX IF NOT EXISTS idx_brain_entries_cat ON brain_entries(category_path, status, updated_at DESC);
			CREATE INDEX IF NOT EXISTS idx_brain_entries_topic ON brain_entries(topic_key, created_at DESC);

			CREATE TABLE IF NOT EXISTS conversation_summaries (
				conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
				title TEXT NOT NULL,
				summary TEXT NOT NULL,
				key_topics_json TEXT,
				updated_at INTEGER NOT NULL
			);

			CREATE TABLE IF NOT EXISTS study_mastery (
				id TEXT PRIMARY KEY,
				topic TEXT NOT NULL,
				question_key TEXT UNIQUE NOT NULL,
				correct_count INTEGER DEFAULT 0 NOT NULL,
				wrong_count INTEGER DEFAULT 0 NOT NULL,
				streak INTEGER DEFAULT 0 NOT NULL,
				ease_factor REAL DEFAULT 2.5 NOT NULL,
				interval_days REAL DEFAULT 1 NOT NULL,
				next_review_at INTEGER NOT NULL,
				last_reviewed_at INTEGER NOT NULL,
				conversation_id TEXT,
				created_at INTEGER NOT NULL,
				updated_at INTEGER NOT NULL
			);
		`);
		try {
			this.db.exec("ALTER TABLE rag_chunks ADD COLUMN embedding_json TEXT");
		} catch {
			// Column already exists on fresh DBs
		}
		try {
			this.db.exec("ALTER TABLE settings ADD COLUMN blacklisted_models_json TEXT DEFAULT '[]' NOT NULL");
		} catch {
			// Column already exists
		}
		try {
			this.db.exec("ALTER TABLE settings ADD COLUMN auto_switch_timeout_sec INTEGER DEFAULT 10 NOT NULL");
		} catch {
			// Column already exists
		}
		try {
			this.db.exec("ALTER TABLE settings ADD COLUMN auto_router_enabled INTEGER DEFAULT 1 NOT NULL");
		} catch {
			// Column already exists
		}
		try {
			this.db.exec("ALTER TABLE settings ADD COLUMN assistant_prefs_json TEXT DEFAULT '{}' NOT NULL");
		} catch {
			// Column already exists
		}
		this.seedDefaultBrainCategories();
	}

	private mapProject(row: Record<string, unknown>): DbProject {
		return {
			id: String(row.id),
			userId: "local-owner",
			name: String(row.name),
			description: (row.description as string | null) ?? null,
			instructions: (row.instructions as string | null) ?? null,
			folderPath: (row.folder_path as string | null) ?? null,
			icon: null,
			color: (row.color as string | null) ?? "#3b82f6",
			version: 1,
			createdAt: Number(row.created_at),
			updatedAt: Number(row.updated_at),
			deletedAt: null,
		};
	}

	private mapConversation(row: Record<string, unknown>): DbConversation {
		return {
			id: String(row.id),
			userId: "local-owner",
			title: String(row.title),
			projectId: (row.project_id as string | null) ?? null,
			providerId: String(row.provider_id),
			modelId: String(row.model_id),
			agentMode: row.agent_mode === "workspace" ? "workspace" : "chat",
			systemInstruction: (row.system_instruction as string | null) ?? null,
			archivedAt: row.archived_at == null ? null : Number(row.archived_at),
			pinned: Boolean(row.pinned),
			messageCount: Number(row.message_count ?? 0),
			lastMessageAt:
				row.last_message_at == null ? null : Number(row.last_message_at),
			version: 1,
			createdAt: Number(row.created_at),
			updatedAt: Number(row.updated_at),
			deletedAt: null,
		};
	}

	private mapMessage(row: Record<string, unknown>): DbMessage {
		const parseJson = <T>(raw: unknown, fallback: T): T => {
			if (typeof raw !== "string" || !raw) return fallback;
			try {
				return JSON.parse(raw) as T;
			} catch {
				return fallback;
			}
		};
		return {
			id: String(row.id),
			userId: "local-owner",
			conversationId: String(row.conversation_id),
			role: row.role as DbMessage["role"],
			blocks: parseJson<unknown[]>(row.blocks_json, []),
			modelUsed: parseJson<DbMessage["modelUsed"]>(row.model_used_json, null),
			usage: parseJson<DbMessage["usage"]>(row.usage_json, null),
			editedFromId: (row.edited_from_id as string | null) ?? null,
			attachments: parseJson<unknown[] | null>(row.attachments_json, null),
			version: 1,
			createdAt: Number(row.created_at),
			updatedAt: Number(row.updated_at),
			deletedAt: null,
		};
	}

	private mapMemory(row: Record<string, unknown>): DbMemory {
		return {
			id: String(row.id),
			userId: "local-owner",
			layer: row.layer as DbMemory["layer"],
			kind: "fact",
			subject: String(row.subject),
			content: String(row.content),
			confidence: 1,
			sourceConversationId:
				(row.source_conversation_id as string | null) ?? null,
			metadata: null,
			version: 1,
			createdAt: Number(row.created_at),
			updatedAt: Number(row.updated_at),
			deletedAt: null,
		};
	}

	listProjects(): DbProject[] {
		const rows = this.db
			.prepare("SELECT * FROM projects ORDER BY updated_at DESC")
			.all() as Record<string, unknown>[];
		return rows.map((r) => this.mapProject(r));
	}

	getProject(id: string): DbProject | null {
		const row = this.db
			.prepare("SELECT * FROM projects WHERE id = ?")
			.get(id) as Record<string, unknown> | undefined;
		return row ? this.mapProject(row) : null;
	}

	upsertProject(input: {
		id: string;
		name: string;
		description?: string | null;
		instructions?: string | null;
		folderPath?: string | null;
		color?: string | null;
	}): DbProject {
		const now = Date.now();
		const existing = this.getProject(input.id);
		if (existing) {
			this.db
				.prepare(
					`UPDATE projects SET name = ?, description = ?, instructions = ?, folder_path = ?, color = ?, updated_at = ? WHERE id = ?`,
				)
				.run(
					input.name,
					input.description ?? existing.description,
					input.instructions ?? existing.instructions,
					input.folderPath ?? existing.folderPath,
					input.color ?? existing.color,
					now,
					input.id,
				);
		} else {
			this.db
				.prepare(
					`INSERT INTO projects (id, name, description, instructions, folder_path, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.run(
					input.id,
					input.name,
					input.description ?? null,
					input.instructions ?? null,
					input.folderPath ?? null,
					input.color ?? "#3b82f6",
					now,
					now,
				);
		}
		return this.getProject(input.id)!;
	}

	deleteProject(id: string): void {
		this.db.prepare("DELETE FROM rag_chunks_fts WHERE project_id = ?").run(id);
		this.db.prepare("DELETE FROM rag_chunks WHERE project_id = ?").run(id);
		this.db.prepare("DELETE FROM projects WHERE id = ?").run(id);
	}

	private mapProjectFile(row: Record<string, unknown>): DbProjectFile {
		return {
			id: String(row.id),
			projectId: String(row.project_id),
			name: String(row.name),
			mimeType: String(row.mime_type),
			sizeBytes: Number(row.size_bytes),
			kind: String(row.kind),
			storagePath: String(row.storage_path),
			extractedText: String(row.extracted_text ?? ""),
			createdAt: Number(row.created_at),
		};
	}

	listProjectFiles(projectId: string): DbProjectFile[] {
		const rows = this.db
			.prepare(
				"SELECT * FROM project_files WHERE project_id = ? ORDER BY created_at DESC",
			)
			.all(projectId) as Record<string, unknown>[];
		return rows.map((r) => this.mapProjectFile(r));
	}

	getProjectFile(fileId: string): DbProjectFile | null {
		const row = this.db
			.prepare("SELECT * FROM project_files WHERE id = ?")
			.get(fileId) as Record<string, unknown> | undefined;
		return row ? this.mapProjectFile(row) : null;
	}

	addProjectFile(input: {
		id: string;
		projectId: string;
		name: string;
		mimeType: string;
		sizeBytes: number;
		kind: string;
		storagePath: string;
		extractedText: string;
	}): DbProjectFile {
		const now = Date.now();
		this.db
			.prepare(
				`INSERT INTO project_files (id, project_id, name, mime_type, size_bytes, kind, storage_path, extracted_text, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.run(
				input.id,
				input.projectId,
				input.name,
				input.mimeType,
				input.sizeBytes,
				input.kind,
				input.storagePath,
				input.extractedText,
				now,
			);
		this.indexRagDocument({
			sourceType: "project_file",
			projectId: input.projectId,
			fileId: input.id,
			title: input.name,
			text: input.extractedText,
		});
		return this.getProjectFile(input.id)!;
	}

	deleteProjectFile(fileId: string): DbProjectFile | null {
		const existing = this.getProjectFile(fileId);
		if (!existing) return null;
		this.removeRagByFileId(fileId);
		this.db.prepare("DELETE FROM project_files WHERE id = ?").run(fileId);
		return existing;
	}

	private removeRagByFileId(fileId: string): void {
		const rows = this.db
			.prepare("SELECT id FROM rag_chunks WHERE file_id = ?")
			.all(fileId) as Array<{ id: string }>;
		for (const r of rows) {
			this.db.prepare("DELETE FROM rag_chunks_fts WHERE chunk_id = ?").run(r.id);
		}
		this.db.prepare("DELETE FROM rag_chunks WHERE file_id = ?").run(fileId);
	}

	indexRagDocument(input: {
		sourceType: RagSourceType;
		projectId?: string | null;
		conversationId?: string | null;
		fileId?: string | null;
		title: string;
		text: string;
	}): number {
		if (input.fileId) {
			this.removeRagByFileId(input.fileId);
		}
		const clean = input.text.replace(/\r\n/g, "\n").trim();
		if (!clean) return 0;

		const chunks = chunkDocumentText(clean, 1000, 160);
		const now = Date.now();
		const insertChunk = this.db.prepare(
			`INSERT INTO rag_chunks (id, source_type, project_id, conversation_id, file_id, title, chunk_index, content, embedding_json, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		);
		const insertFts = this.db.prepare(
			`INSERT INTO rag_chunks_fts (chunk_id, source_type, project_id, conversation_id, title, content)
			 VALUES (?, ?, ?, ?, ?, ?)`,
		);
		chunks.forEach((chunkText, idx) => {
			const chunkId = `${input.fileId ?? input.sourceType}-${idx}-${now}-${Math.random().toString(36).slice(2, 7)}`;
			const vec = computeLocalEmbedding(`${input.title} ${chunkText}`);
			insertChunk.run(
				chunkId,
				input.sourceType,
				input.projectId ?? null,
				input.conversationId ?? null,
				input.fileId ?? null,
				input.title,
				idx,
				chunkText,
				JSON.stringify(vec),
				now,
			);
			insertFts.run(
				chunkId,
				input.sourceType,
				input.projectId ?? "",
				input.conversationId ?? "",
				input.title,
				chunkText,
			);
		});
		return chunks.length;
	}

	searchRag(
		query: string,
		opts?: {
			projectId?: string | null;
			conversationId?: string | null;
			sourceTypes?: RagSourceType[];
			limit?: number;
		},
	): RagHit[] {
		const limit = Math.min(20, Math.max(1, opts?.limit ?? 8));
		const terms = query
			.replace(/[^\p{L}\p{N}\s]/gu, " ")
			.trim()
			.split(/\s+/)
			.filter((t) => t.length >= 2)
			.slice(0, 10);

		const candidateMap = new Map<
			string,
			RagHit & { ftsRank?: number; vecSim?: number }
		>();

		// 1) FTS5 BM25 keyword retrieval
		if (terms.length > 0) {
			const ftsQuery = terms.map((t) => `${t}*`).join(" OR ");
			const filters: string[] = ["rag_chunks_fts MATCH ?"];
			const params: Array<string | number> = [ftsQuery];
			if (opts?.projectId) {
				filters.push("c.project_id = ?");
				params.push(opts.projectId);
			}
			if (opts?.conversationId && !opts?.projectId) {
				filters.push("c.conversation_id = ?");
				params.push(opts.conversationId);
			}
			if (opts?.sourceTypes && opts.sourceTypes.length > 0) {
				const ph = opts.sourceTypes.map(() => "?").join(",");
				filters.push(`c.source_type IN (${ph})`);
				params.push(...opts.sourceTypes);
			}
			params.push(limit * 3);

			try {
				const rows = this.db
					.prepare(
						`SELECT c.id AS chunkId, c.source_type AS sourceType, c.project_id AS projectId,
						        c.conversation_id AS conversationId, c.file_id AS fileId,
						        c.title AS title, c.content AS content,
						        snippet(rag_chunks_fts, 5, '', '', '…', 24) AS snippet,
						        bm25(rag_chunks_fts) AS rankScore
						 FROM rag_chunks_fts
						 JOIN rag_chunks c ON c.id = rag_chunks_fts.chunk_id
						 WHERE ${filters.join(" AND ")}
						 ORDER BY rankScore ASC
						 LIMIT ?`,
					)
					.all(...params) as Array<Record<string, unknown>>;
				rows.forEach((r, idx) => {
					const cid = String(r.chunkId);
					candidateMap.set(cid, {
						chunkId: cid,
						sourceType: String(r.sourceType) as RagHit["sourceType"],
						projectId: (r.projectId as string | null) ?? null,
						conversationId: (r.conversationId as string | null) ?? null,
						fileId: (r.fileId as string | null) ?? null,
						title: String(r.title),
						snippet: String(r.snippet ?? String(r.content).slice(0, 220)),
						content: String(r.content),
						score: Number(r.rankScore ?? 0),
						ftsRank: idx + 1,
					});
				});
			} catch {
				// fallback cleanly to vector + recency below
			}
		}

		// 2) Dense Vector Cosine Similarity retrieval across scoped chunks
		const queryVec = query.trim() ? computeLocalEmbedding(query) : null;
		if (queryVec) {
			const scopeFilters: string[] = ["embedding_json IS NOT NULL"];
			const scopeParams: Array<string | number> = [];
			if (opts?.projectId) {
				scopeFilters.push("project_id = ?");
				scopeParams.push(opts.projectId);
			} else if (opts?.conversationId) {
				scopeFilters.push("conversation_id = ?");
				scopeParams.push(opts.conversationId);
			}
			if (opts?.sourceTypes && opts.sourceTypes.length > 0) {
				const ph = opts.sourceTypes.map(() => "?").join(",");
				scopeFilters.push(`source_type IN (${ph})`);
				scopeParams.push(...opts.sourceTypes);
			}
			scopeParams.push(300);

			const vecRows = this.db
				.prepare(
					`SELECT id AS chunkId, source_type AS sourceType, project_id AS projectId,
					        conversation_id AS conversationId, file_id AS fileId,
					        title, content, embedding_json AS embeddingJson
					 FROM rag_chunks
					 WHERE ${scopeFilters.join(" AND ")}
					 ORDER BY created_at DESC
					 LIMIT ?`,
				)
				.all(...scopeParams) as Array<Record<string, unknown>>;

			const scoredVec: Array<{
				row: Record<string, unknown>;
				sim: number;
			}> = [];
			for (const r of vecRows) {
				try {
					const vec = JSON.parse(String(r.embeddingJson)) as number[];
					const sim = cosineSimilarity(queryVec, vec);
					if (sim > 0.14) scoredVec.push({ row: r, sim });
				} catch {
					// ignore malformed vector
				}
			}
			scoredVec.sort((a, b) => b.sim - a.sim);
			scoredVec.slice(0, limit * 2).forEach(({ row: r, sim }, vIdx) => {
				const cid = String(r.chunkId);
				const prev = candidateMap.get(cid);
				if (prev) {
					prev.vecSim = sim;
					prev.score = prev.ftsRank
						? 1 / (20 + prev.ftsRank) + 1 / (20 + (vIdx + 1)) + sim * 0.4
						: sim;
				} else {
					candidateMap.set(cid, {
						chunkId: cid,
						sourceType: String(r.sourceType) as RagHit["sourceType"],
						projectId: (r.projectId as string | null) ?? null,
						conversationId: (r.conversationId as string | null) ?? null,
						fileId: (r.fileId as string | null) ?? null,
						title: String(r.title),
						snippet: String(r.content).slice(0, 220),
						content: String(r.content),
						score: 1 / (20 + (vIdx + 1)) + sim * 0.4,
						vecSim: sim,
					});
				}
			});
		}

		if (candidateMap.size > 0) {
			return [...candidateMap.values()]
				.map((item) => ({
					...item,
					score:
						(item.ftsRank ? 1 / (20 + item.ftsRank) : 0) +
						(item.vecSim ? item.vecSim * 0.6 : 0),
				}))
				.sort((a, b) => b.score - a.score)
				.slice(0, limit);
		}

		// 3) Recency fallback within scoped project/conversation if FTS + vector had no hits
		if (opts?.projectId || opts?.conversationId) {
			const fallbackFilters: string[] = [
				opts.projectId ? "project_id = ?" : "conversation_id = ?",
			];
			const fallbackParams: Array<string | number> = [
				(opts.projectId ?? opts.conversationId)!,
			];
			if (opts.sourceTypes && opts.sourceTypes.length > 0) {
				const ph = opts.sourceTypes.map(() => "?").join(",");
				fallbackFilters.push(`source_type IN (${ph})`);
				fallbackParams.push(...opts.sourceTypes);
			}
			fallbackParams.push(limit);
			const rows = this.db
				.prepare(
					`SELECT id AS chunkId, source_type AS sourceType, project_id AS projectId,
					        conversation_id AS conversationId, file_id AS fileId,
					        title, content
					 FROM rag_chunks
					 WHERE ${fallbackFilters.join(" AND ")}
					 ORDER BY created_at DESC, chunk_index ASC
					 LIMIT ?`,
				)
				.all(...fallbackParams) as Array<Record<string, unknown>>;
			return rows.map((r) => ({
				chunkId: String(r.chunkId),
				sourceType: String(r.sourceType) as RagHit["sourceType"],
				projectId: (r.projectId as string | null) ?? null,
				conversationId: (r.conversationId as string | null) ?? null,
				fileId: (r.fileId as string | null) ?? null,
				title: String(r.title),
				snippet: String(r.content).slice(0, 220),
				content: String(r.content),
				score: 0,
			}));
		}

		return [];
	}

	searchPastConversationsAndMemories(
		query: string,
		limit = 8,
	): Array<{
		kind: "memory" | "message";
		title: string;
		conversationId: string | null;
		snippet: string;
	}> {
		const out: Array<{
			kind: "memory" | "message";
			title: string;
			conversationId: string | null;
			snippet: string;
		}> = [];
		const trimmed = query.trim();
		const like = `%${trimmed}%`;

		const memRows = trimmed
			? (this.db
					.prepare(
						`SELECT subject, content, source_conversation_id AS conversationId
						 FROM memories
						 WHERE subject LIKE ? OR content LIKE ?
						 ORDER BY updated_at DESC LIMIT ?`,
					)
					.all(like, like, limit) as Array<Record<string, unknown>>)
			: (this.db
					.prepare(
						`SELECT subject, content, source_conversation_id AS conversationId
						 FROM memories ORDER BY updated_at DESC LIMIT ?`,
					)
					.all(limit) as Array<Record<string, unknown>>);

		for (const m of memRows) {
			out.push({
				kind: "memory",
				title: String(m.subject),
				conversationId: (m.conversationId as string | null) ?? null,
				snippet: String(m.content),
			});
		}

		if (trimmed) {
			const msgHits = this.searchConversations(trimmed);
			for (const h of msgHits.slice(0, limit)) {
				out.push({
					kind: "message",
					title: h.title,
					conversationId: h.conversationId,
					snippet: h.snippet,
				});
			}
		}
		return out.slice(0, limit * 2);
	}

	listConversations(): DbConversation[] {
		const rows = this.db
			.prepare(
				"SELECT * FROM conversations ORDER BY COALESCE(last_message_at, updated_at) DESC LIMIT 500",
			)
			.all() as Record<string, unknown>[];
		return rows.map((r) => this.mapConversation(r));
	}

	getConversation(id: string): DbConversation | null {
		const row = this.db
			.prepare("SELECT * FROM conversations WHERE id = ?")
			.get(id) as Record<string, unknown> | undefined;
		return row ? this.mapConversation(row) : null;
	}

	createConversation(input: {
		id: string;
		title: string;
		projectId?: string | null;
		providerId: string;
		modelId: string;
		agentMode?: "chat" | "workspace";
		systemInstruction?: string | null;
	}): DbConversation {
		const now = Date.now();
		this.db
			.prepare(
				`INSERT INTO conversations (id, title, project_id, provider_id, model_id, agent_mode, system_instruction, pinned, archived_at, message_count, last_message_at, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, ?, ?, ?)`,
			)
			.run(
				input.id,
				input.title,
				input.projectId ?? null,
				input.providerId,
				input.modelId,
				input.agentMode ?? "chat",
				input.systemInstruction ?? null,
				now,
				now,
				now,
			);
		return this.getConversation(input.id)!;
	}

	updateConversation(
		id: string,
		patch: Partial<{
			title: string;
			projectId: string | null;
			providerId: string;
			modelId: string;
			agentMode: "chat" | "workspace";
			systemInstruction: string | null;
			pinned: boolean;
			archivedAt: number | null;
		}>,
	): DbConversation | null {
		const existing = this.getConversation(id);
		if (!existing) return null;
		const now = Date.now();
		this.db
			.prepare(
				`UPDATE conversations SET
					title = ?, project_id = ?, provider_id = ?, model_id = ?, agent_mode = ?,
					system_instruction = ?, pinned = ?, archived_at = ?, updated_at = ?
				 WHERE id = ?`,
			)
			.run(
				patch.title ?? existing.title,
				patch.projectId !== undefined ? patch.projectId : existing.projectId,
				patch.providerId ?? existing.providerId,
				patch.modelId ?? existing.modelId,
				patch.agentMode ?? existing.agentMode,
				patch.systemInstruction !== undefined
					? patch.systemInstruction
					: existing.systemInstruction,
				patch.pinned !== undefined
					? patch.pinned
						? 1
						: 0
					: existing.pinned
						? 1
						: 0,
				patch.archivedAt !== undefined ? patch.archivedAt : existing.archivedAt,
				now,
				id,
			);
		return this.getConversation(id);
	}

	deleteConversation(id: string): void {
		// Cascade delete Second Brain entries & their RAG chunks sourced from this chat
		const linkedEntries = this.db
			.prepare("SELECT id FROM brain_entries WHERE source_conversation_id = ?")
			.all(id) as Array<{ id: string }>;
		for (const entry of linkedEntries) {
			this.db
				.prepare(
					"DELETE FROM rag_chunks_fts WHERE chunk_id IN (SELECT id FROM rag_chunks WHERE file_id = ? AND source_type = 'brain_entry')",
				)
				.run(entry.id);
			this.db
				.prepare(
					"DELETE FROM rag_chunks WHERE file_id = ? AND source_type = 'brain_entry'",
				)
				.run(entry.id);
		}
		this.db
			.prepare("DELETE FROM brain_entries WHERE source_conversation_id = ?")
			.run(id);
		this.db
			.prepare("DELETE FROM memories WHERE source_conversation_id = ?")
			.run(id);
		this.db
			.prepare("DELETE FROM rag_chunks_fts WHERE conversation_id = ?")
			.run(id);
		this.db
			.prepare("DELETE FROM rag_chunks WHERE conversation_id = ?")
			.run(id);
		this.db
			.prepare("DELETE FROM conversation_summaries WHERE conversation_id = ?")
			.run(id);
		this.db
			.prepare("DELETE FROM messages_fts WHERE conversation_id = ?")
			.run(id);
		this.db.prepare("DELETE FROM conversations WHERE id = ?").run(id);
	}

	listMessages(conversationId: string): DbMessage[] {
		const rows = this.db
			.prepare(
				"SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC",
			)
			.all(conversationId) as Record<string, unknown>[];
		return rows.map((r) => this.mapMessage(r));
	}

	private extractSearchText(blocks: unknown[]): string {
		const parts: string[] = [];
		for (const b of blocks) {
			if (typeof b !== "object" || b === null) continue;
			const rec = b as Record<string, unknown>;
			if (typeof rec.text === "string") parts.push(rec.text);
			if (typeof rec.markdown === "string") parts.push(rec.markdown);
			if (typeof rec.code === "string") parts.push(rec.code);
		}
		return parts.join("\n");
	}

	upsertMessage(msg: {
		id: string;
		conversationId: string;
		role: "user" | "assistant" | "system" | "tool";
		blocks: unknown[];
		modelUsed?: { providerId: string; modelId: string } | null;
		usage?: Record<string, unknown> | null;
		editedFromId?: string | null;
		attachments?: unknown[] | null;
		createdAt?: number;
	}): DbMessage {
		const now = msg.createdAt ?? Date.now();
		const existing = this.db
			.prepare("SELECT created_at FROM messages WHERE id = ?")
			.get(msg.id) as { created_at: number } | undefined;

		if (existing) {
			this.db
				.prepare(
					`UPDATE messages SET blocks_json = ?, model_used_json = ?, usage_json = ?, attachments_json = ?, updated_at = ? WHERE id = ?`,
				)
				.run(
					JSON.stringify(msg.blocks),
					msg.modelUsed ? JSON.stringify(msg.modelUsed) : null,
					msg.usage ? JSON.stringify(msg.usage) : null,
					msg.attachments ? JSON.stringify(msg.attachments) : null,
					Date.now(),
					msg.id,
				);
			this.db
				.prepare("DELETE FROM messages_fts WHERE message_id = ?")
				.run(msg.id);
		} else {
			this.db
				.prepare(
					`INSERT INTO messages (id, conversation_id, role, blocks_json, model_used_json, usage_json, edited_from_id, attachments_json, created_at, updated_at)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.run(
					msg.id,
					msg.conversationId,
					msg.role,
					JSON.stringify(msg.blocks),
					msg.modelUsed ? JSON.stringify(msg.modelUsed) : null,
					msg.usage ? JSON.stringify(msg.usage) : null,
					msg.editedFromId ?? null,
					msg.attachments ? JSON.stringify(msg.attachments) : null,
					now,
					now,
				);
		}

		const searchText = this.extractSearchText(msg.blocks);
		if (searchText.trim()) {
			this.db
				.prepare(
					"INSERT INTO messages_fts (message_id, conversation_id, content) VALUES (?, ?, ?)",
				)
				.run(msg.id, msg.conversationId, searchText);

			// Index clean non-thinking message content into Hybrid RAG (`rag_chunks`) for cross-chat recall
			const cleanForRag = searchText
				.replace(/<think>[\s\S]*?<\/think>/gi, " ")
				.replace(/\s+/g, " ")
				.trim();
			if (cleanForRag.length >= 16) {
				const conv = this.getConversation(msg.conversationId);
				this.indexRagDocument({
					sourceType: "chat_message",
					projectId: conv?.projectId ?? null,
					conversationId: msg.conversationId,
					fileId: `msg:${msg.id}`,
					title: `${conv?.title ?? "Chat"} (${msg.role})`,
					text: cleanForRag,
				});
			}
		}

		this.touchConversationCounters(msg.conversationId);
		const row = this.db
			.prepare("SELECT * FROM messages WHERE id = ?")
			.get(msg.id) as Record<string, unknown>;
		return this.mapMessage(row);
	}

	private touchConversationCounters(conversationId: string): void {
		const stats = this.db
			.prepare(
				"SELECT COUNT(*) AS cnt, MAX(created_at) AS last_ts FROM messages WHERE conversation_id = ?",
			)
			.get(conversationId) as { cnt: number; last_ts: number | null };
		this.db
			.prepare(
				"UPDATE conversations SET message_count = ?, last_message_at = COALESCE(?, last_message_at), updated_at = ? WHERE id = ?",
			)
			.run(stats.cnt, stats.last_ts, Date.now(), conversationId);
	}

	searchConversations(query: string): Array<{
		conversationId: string;
		title: string;
		snippet: string;
	}> {
		const trimmed = query.trim();
		if (!trimmed) return [];
		const like = `%${trimmed}%`;
		const titleHits = this.db
			.prepare(
				"SELECT id AS conversationId, title, title AS snippet FROM conversations WHERE archived_at IS NULL AND title LIKE ? ORDER BY COALESCE(last_message_at, updated_at) DESC LIMIT 20",
			)
			.all(like) as Array<{
			conversationId: string;
			title: string;
			snippet: string;
		}>;

		const seen = new Set(titleHits.map((h) => h.conversationId));
		const ftsQuery = trimmed
			.replace(/[^\p{L}\p{N}\s]/gu, " ")
			.trim()
			.split(/\s+/)
			.filter(Boolean)
			.map((t) => `${t}*`)
			.join(" ");

		if (!ftsQuery) return titleHits;

		try {
			const msgHits = this.db
				.prepare(
					`SELECT f.conversation_id AS conversationId, c.title AS title, snippet(messages_fts, 2, '', '', '…', 16) AS snippet
					 FROM messages_fts f
					 JOIN conversations c ON c.id = f.conversation_id
					 WHERE c.archived_at IS NULL AND messages_fts MATCH ?
					 LIMIT 25`,
				)
				.all(ftsQuery) as Array<{
				conversationId: string;
				title: string;
				snippet: string;
			}>;
			for (const hit of msgHits) {
				if (!seen.has(hit.conversationId)) {
					seen.add(hit.conversationId);
					titleHits.push(hit);
				}
			}
		} catch {
			// Fallback cleanly if FTS syntax is unusual
		}
		return titleHits.slice(0, 30);
	}

	listMemories(): DbMemory[] {
		const rows = this.db
			.prepare("SELECT * FROM memories ORDER BY updated_at DESC")
			.all() as Record<string, unknown>[];
		return rows.map((r) => this.mapMemory(r));
	}

	addMemory(input: {
		id: string;
		layer: DbMemory["layer"];
		subject: string;
		content: string;
		sourceConversationId?: string | null;
	}): DbMemory {
		const now = Date.now();
		this.db
			.prepare(
				`INSERT INTO memories (id, layer, subject, content, source_conversation_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			)
			.run(
				input.id,
				input.layer,
				input.subject,
				input.content,
				input.sourceConversationId ?? null,
				now,
				now,
			);
		this.indexRagDocument({
			sourceType: "memory",
			conversationId: input.sourceConversationId ?? null,
			fileId: input.id,
			title: input.subject,
			text: `${input.subject}: ${input.content}`,
		});
		const row = this.db
			.prepare("SELECT * FROM memories WHERE id = ?")
			.get(input.id) as Record<string, unknown>;
		return this.mapMemory(row);
	}

	deleteMemory(id: string): void {
		this.removeRagByFileId(id);
		this.db.prepare("DELETE FROM memories WHERE id = ?").run(id);
	}

	getSettings(): DbSettings {
		const row = this.db
			.prepare("SELECT * FROM settings WHERE id = 'app'")
			.get() as Record<string, unknown> | undefined;
		if (!row) {
			const now = Date.now();
			this.db
				.prepare(
					`INSERT INTO settings (id, theme, custom_instructions, enter_to_send, default_provider_id, default_model_id, paid_models_enabled, opencode_url, speech_voice, blacklisted_models_json, auto_router_enabled, auto_switch_timeout_sec, created_at, updated_at)
					 VALUES ('app', 'dark', NULL, 1, NULL, NULL, 0, NULL, NULL, '[]', 1, 10, ?, ?)`,
				)
				.run(now, now);
			return this.getSettings();
		}
		let blacklistedModels: string[] = [];
		try {
			const parsed = JSON.parse(String(row.blacklisted_models_json ?? "[]")) as unknown;
			if (Array.isArray(parsed)) {
				blacklistedModels = parsed.filter((x): x is string => typeof x === "string");
			}
		} catch {
			blacklistedModels = [];
		}
		const rawTimeout = row.auto_switch_timeout_sec;
		const parsedTimeout =
			rawTimeout == null || !Number.isFinite(Number(rawTimeout))
				? 10
				: Math.max(0, Math.min(120, Math.round(Number(rawTimeout))));
		const rawAutoRouter = row.auto_router_enabled;
		const autoRouterEnabled =
			rawAutoRouter == null
				? parsedTimeout > 0
				: Boolean(Number(rawAutoRouter)) && parsedTimeout > 0;
		const autoSwitchTimeoutSec = parsedTimeout;
		let assistantPrefs = normalizeAssistantPrefs(undefined);
		try {
			const rawPrefs = JSON.parse(String(row.assistant_prefs_json ?? "{}")) as unknown;
			assistantPrefs = normalizeAssistantPrefs(rawPrefs);
		} catch {
			assistantPrefs = normalizeAssistantPrefs(undefined);
		}
		return {
			id: "app",
			theme: (row.theme as DbSettings["theme"]) ?? "dark",
			customInstructions: (row.custom_instructions as string | null) ?? null,
			enterToSend: Boolean(row.enter_to_send),
			defaultProviderId: (row.default_provider_id as string | null) ?? null,
			defaultModelId: (row.default_model_id as string | null) ?? null,
			paidModelsEnabled: Boolean(row.paid_models_enabled),
			opencodeUrl: (row.opencode_url as string | null) ?? null,
			speechVoice: (row.speech_voice as string | null) ?? null,
			blacklistedModels,
			autoRouterEnabled,
			autoSwitchTimeoutSec,
			assistantPrefs,
			version: 1,
			createdAt: Number(row.created_at),
			updatedAt: Number(row.updated_at),
			deletedAt: null,
		};
	}

	saveSettings(patch: Partial<DbSettings>): DbSettings {
		const current = this.getSettings();
		const now = Date.now();
		const nextBlacklist =
			patch.blacklistedModels !== undefined
				? Array.from(new Set(patch.blacklistedModels.filter((x) => typeof x === "string" && x.trim())))
				: current.blacklistedModels;
		const rawNextTimeout =
			patch.autoSwitchTimeoutSec !== undefined &&
			Number.isFinite(patch.autoSwitchTimeoutSec)
				? Math.max(0, Math.min(120, Math.round(patch.autoSwitchTimeoutSec)))
				: current.autoSwitchTimeoutSec;
		const nextAutoRouterEnabled =
			patch.autoRouterEnabled !== undefined
				? Boolean(patch.autoRouterEnabled)
				: patch.autoSwitchTimeoutSec !== undefined
					? rawNextTimeout > 0
					: current.autoRouterEnabled;
		const nextTimeout =
			nextAutoRouterEnabled && rawNextTimeout === 0 ? 10 : rawNextTimeout;
		const nextAssistantPrefs =
			patch.assistantPrefs !== undefined
				? normalizeAssistantPrefs({
						...current.assistantPrefs,
						...patch.assistantPrefs,
					})
				: current.assistantPrefs;
		this.db
			.prepare(
				`UPDATE settings SET
					theme = ?, custom_instructions = ?, enter_to_send = ?,
					default_provider_id = ?, default_model_id = ?, paid_models_enabled = ?,
					opencode_url = ?, speech_voice = ?, blacklisted_models_json = ?, auto_router_enabled = ?, auto_switch_timeout_sec = ?, assistant_prefs_json = ?, updated_at = ?
				 WHERE id = 'app'`,
			)
			.run(
				patch.theme ?? current.theme,
				patch.customInstructions !== undefined
					? patch.customInstructions
					: current.customInstructions,
				patch.enterToSend !== undefined
					? patch.enterToSend
						? 1
						: 0
					: current.enterToSend
						? 1
						: 0,
				patch.defaultProviderId !== undefined
					? patch.defaultProviderId
					: current.defaultProviderId,
				patch.defaultModelId !== undefined
					? patch.defaultModelId
					: current.defaultModelId,
				patch.paidModelsEnabled !== undefined
					? patch.paidModelsEnabled
						? 1
						: 0
					: current.paidModelsEnabled
						? 1
						: 0,
				patch.opencodeUrl !== undefined
					? patch.opencodeUrl
					: current.opencodeUrl,
				patch.speechVoice !== undefined
					? patch.speechVoice
					: current.speechVoice,
				JSON.stringify(nextBlacklist),
				nextAutoRouterEnabled ? 1 : 0,
				nextTimeout,
				JSON.stringify(nextAssistantPrefs),
				now,
			);
		return this.getSettings();
	}

	exportAll() {
		const conversations = this.listConversations();
		const allMessages: DbMessage[] = [];
		for (const c of conversations) {
			allMessages.push(...this.listMessages(c.id));
		}
		return {
			version: 1 as const,
			exportedAt: new Date().toISOString(),
			data: {
				conversations,
				messages: allMessages,
				projects: this.listProjects(),
				memories: this.listMemories(),
				attachments: [],
				settings: this.getSettings(),
			},
		};
	}

	importBundle(bundle: {
		data: {
			projects?: Array<{
				id: string;
				name: string;
				description?: string | null;
				instructions?: string | null;
				color?: string | null;
			}>;
			conversations?: Array<{
				id: string;
				title: string;
				projectId?: string | null;
				providerId: string;
				modelId: string;
				systemInstruction?: string | null;
				pinned?: boolean;
				archivedAt?: number | null;
			}>;
			messages?: Array<{
				id: string;
				conversationId: string;
				role: "user" | "assistant" | "system" | "tool";
				blocks: unknown[];
				modelUsed?: { providerId: string; modelId: string } | null;
				usage?: Record<string, unknown> | null;
				editedFromId?: string | null;
				attachments?: unknown[] | null;
				createdAt?: number;
			}>;
		};
	}): { imported: number; skipped: number } {
		let imported = 0;
		let skipped = 0;

		for (const proj of bundle.data.projects ?? []) {
			if (this.getProject(proj.id)) {
				skipped++;
			} else {
				this.upsertProject(proj);
				imported++;
			}
		}

		for (const conv of bundle.data.conversations ?? []) {
			if (this.getConversation(conv.id)) {
				skipped++;
			} else {
				this.createConversation({
					id: conv.id,
					title: conv.title,
					projectId: conv.projectId ?? null,
					providerId: conv.providerId || "opencode",
					modelId: conv.modelId || "opencode/deepseek-v4.1-flash-free",
					systemInstruction: conv.systemInstruction ?? null,
				});
				if (conv.pinned || conv.archivedAt != null) {
					this.updateConversation(conv.id, {
						pinned: Boolean(conv.pinned),
						archivedAt: conv.archivedAt ?? null,
					});
				}
				imported++;
			}
		}

		for (const msg of bundle.data.messages ?? []) {
			const exists = this.db
				.prepare("SELECT 1 FROM messages WHERE id = ?")
				.get(msg.id);
			if (exists) {
				skipped++;
			} else if (this.getConversation(msg.conversationId)) {
				this.upsertMessage(msg);
				imported++;
			} else {
				skipped++;
			}
		}

		return { imported, skipped };
	}

	wipeAll(): void {
		this.db.exec(`
			DELETE FROM rag_chunks_fts;
			DELETE FROM rag_chunks;
			DELETE FROM project_files;
			DELETE FROM brain_entries;
			DELETE FROM brain_categories;
			DELETE FROM conversation_summaries;
			DELETE FROM messages_fts;
			DELETE FROM messages;
			DELETE FROM conversations;
			DELETE FROM projects;
			DELETE FROM memories;
			DELETE FROM settings;
		`);
		this.seedDefaultBrainCategories();
	}

	private seedDefaultBrainCategories(): void {
		const countRow = this.db
			.prepare("SELECT COUNT(*) AS cnt FROM brain_categories")
			.get() as { cnt: number };
		if (countRow.cnt > 0) {
			// Ensure Temporary Brain tier exists on upgraded databases too
			this.ensureBrainCategoryPath(
				"temporary",
				"Temporary Brain",
				"#94a3b8",
				"Transient notes & chat-scoped context (auto-deleted with its chat)",
				99,
			);
			return;
		}

		const seeds: Array<{
			path: string;
			name: string;
			color: string;
			description: string;
			sortOrder: number;
		}> = [
			{ path: "identity", name: "Identity & Basics", color: "#3b82f6", description: "Name, DOB, location, timezone, background", sortOrder: 1 },
			{ path: "language", name: "Languages & Speech Style", color: "#8b5cf6", description: "Languages spoken, communication tone & phrasing patterns", sortOrder: 2 },
			{ path: "focus", name: "Current Focus & Goals", color: "#10b981", description: "What you are actively working on, deadlines, exams", sortOrder: 3 },
			{ path: "decisions", name: "Decisions Log", color: "#f59e0b", description: "Dated decisions with automatic contradiction supersede history", sortOrder: 4 },
			{ path: "projects", name: "Projects", color: "#06b6d4", description: "All nested projects across life, software, CS, hardware & more", sortOrder: 5 },
			{ path: "projects/software", name: "Software Projects", color: "#06b6d4", description: "Apps, web, desktop & coding builds", sortOrder: 1 },
			{ path: "projects/computer-science", name: "Computer Science Projects", color: "#0ea5e9", description: "Algorithms, systems, coursework & research", sortOrder: 2 },
			{ path: "projects/hardware", name: "Hardware Projects", color: "#6366f1", description: "Devices, embedded, setups & laptops", sortOrder: 3 },
			{ path: "projects/life", name: "Life Projects", color: "#14b8a6", description: "Personal goals, routines, finances & plans", sortOrder: 4 },
			{ path: "preferences", name: "Preferences & Lifestyle", color: "#ec4899", description: "Likes, dislikes, habits & tastes", sortOrder: 6 },
			{ path: "preferences/likes", name: "Likes & Favorites", color: "#22c55e", description: "Things you love and prefer", sortOrder: 1 },
			{ path: "preferences/dislikes", name: "Dislikes & Avoid", color: "#ef4444", description: "Things to avoid", sortOrder: 2 },
			{ path: "food", name: "Food & Drinks", color: "#f97316", description: "Favorite foods, diet, coffee/snacks & spots", sortOrder: 7 },
			{ path: "people", name: "People & Circle", color: "#a855f7", description: "Friends, family, professors & teammates", sortOrder: 8 },
			{ path: "temporary", name: "Temporary Brain", color: "#94a3b8", description: "Transient notes & chat-scoped context (auto-deleted with its chat)", sortOrder: 99 },
		];
		for (const s of seeds) {
			this.ensureBrainCategoryPath(s.path, s.name, s.color, s.description, s.sortOrder);
		}
	}

	private mapBrainCategory(row: Record<string, unknown>): BrainCategory {
		return {
			id: String(row.id),
			slug: String(row.slug),
			name: String(row.name),
			parentId: (row.parent_id as string | null) ?? null,
			path: String(row.path),
			color: (row.color as string | null) ?? null,
			description: (row.description as string | null) ?? null,
			sortOrder: Number(row.sort_order ?? 0),
			createdAt: Number(row.created_at),
			updatedAt: Number(row.updated_at),
		};
	}

	private mapBrainEntry(row: Record<string, unknown>): BrainEntry {
		return {
			id: String(row.id),
			categoryId: String(row.category_id),
			categoryPath: String(row.category_path),
			topicKey: String(row.topic_key),
			title: String(row.title),
			content: String(row.content),
			entryType: (String(row.entry_type) || "fact") as BrainEntryType,
			status: row.status === "superseded" ? "superseded" : "active",
			supersedesId: (row.supersedes_id as string | null) ?? null,
			eventDate: String(row.event_date),
			eventTime: String(row.event_time),
			sourceConversationId: (row.source_conversation_id as string | null) ?? null,
			sourceExcerpt: (row.source_excerpt as string | null) ?? null,
			createdAt: Number(row.created_at),
			updatedAt: Number(row.updated_at),
		};
	}

	ensureBrainCategoryPath(
		rawPath: string,
		leafName?: string,
		color?: string | null,
		description?: string | null,
		sortOrder = 50,
	): BrainCategory {
		const segments = rawPath
			.split(/[/>\\]+/)
			.map((s) =>
				s
					.trim()
					.toLowerCase()
					.replace(/[^a-z0-9]+/g, "-")
					.replace(/^-+|-+$/g, ""),
			)
			.filter(Boolean);
		const safeSegments = segments.length > 0 ? segments : ["general"];

		let parentId: string | null = null;
		let currentPath = "";
		let lastCat: BrainCategory | null = null;
		const palette = ["#3b82f6", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#06b6d4", "#f97316"];

		for (let i = 0; i < safeSegments.length; i++) {
			const slug = safeSegments[i]!;
			currentPath = currentPath ? `${currentPath}/${slug}` : slug;
			const existing = this.db
				.prepare("SELECT * FROM brain_categories WHERE path = ?")
				.get(currentPath) as Record<string, unknown> | undefined;
			if (existing) {
				lastCat = this.mapBrainCategory(existing);
				parentId = lastCat.id;
				continue;
			}
			const isLeaf = i === safeSegments.length - 1;
			const displayName =
				(isLeaf && leafName?.trim()) ||
				slug
					.split("-")
					.map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : ""))
					.join(" ");
			const now = Date.now();
			const id = randomUUID();
			const autoColor = color ?? palette[fnv1aHash(currentPath) % palette.length]!;
			this.db
				.prepare(
					`INSERT INTO brain_categories (id, slug, name, parent_id, path, color, description, sort_order, created_at, updated_at)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.run(
					id,
					slug,
					displayName,
					parentId,
					currentPath,
					autoColor,
					isLeaf ? (description ?? null) : null,
					isLeaf ? sortOrder : 50,
					now,
					now,
				);
			const inserted = this.db
				.prepare("SELECT * FROM brain_categories WHERE id = ?")
				.get(id) as Record<string, unknown>;
			lastCat = this.mapBrainCategory(inserted);
			parentId = lastCat.id;
		}
		return lastCat!;
	}

	listBrainCategories(): BrainCategory[] {
		const rows = this.db
			.prepare(
				"SELECT * FROM brain_categories ORDER BY sort_order ASC, name ASC",
			)
			.all() as Record<string, unknown>[];
		return rows.map((r) => this.mapBrainCategory(r));
	}

	deleteBrainCategory(id: string): void {
		const rows = this.db
			.prepare("SELECT id FROM brain_entries WHERE category_id = ?")
			.all(id) as Array<{ id: string }>;
		for (const r of rows) {
			this.removeRagByFileId(`brain:${r.id}`);
		}
		this.db.prepare("DELETE FROM brain_categories WHERE id = ?").run(id);
	}

	listBrainEntries(opts?: {
		categoryPathPrefix?: string;
		status?: "active" | "superseded" | "all";
		limit?: number;
	}): BrainEntry[] {
		const conditions: string[] = [];
		const params: Array<string | number> = [];
		if (opts?.status && opts.status !== "all") {
			conditions.push("status = ?");
			params.push(opts.status);
		}
		if (opts?.categoryPathPrefix) {
			const p = opts.categoryPathPrefix.replace(/\/+$/, "");
			conditions.push("(category_path = ? OR category_path LIKE ?)");
			params.push(p, `${p}/%`);
		}
		const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
		const limit = opts?.limit ?? 500;
		params.push(limit);
		const rows = this.db
			.prepare(
				`SELECT * FROM brain_entries ${where} ORDER BY updated_at DESC, created_at DESC LIMIT ?`,
			)
			.all(...params) as Record<string, unknown>[];
		return rows.map((r) => this.mapBrainEntry(r));
	}

	/**
	 * Insert or update a structured Second Brain entry with automatic temporal
	 * contradiction detection and 2-to-3 superseded history auto-pruning.
	 */
	upsertBrainEntry(input: {
		id?: string;
		categoryPath: string;
		categoryName?: string;
		topicKey?: string;
		title: string;
		content: string;
		entryType?: BrainEntryType;
		sourceConversationId?: string | null;
		sourceExcerpt?: string | null;
		timestampMs?: number;
		maxHistoryRevisions?: number;
	}): BrainEntry {
		const cat = this.ensureBrainCategoryPath(
			input.categoryPath,
			input.categoryName,
		);
		const title = input.title.trim();
		const content = input.content.trim();
		const now = input.timestampMs ?? Date.now();
		const d = new Date(now);
		const pad = (n: number) => String(n).padStart(2, "0");
		const eventDate = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
		const eventTime = `${pad(d.getHours())}:${pad(d.getMinutes())}`;

		const normSlug = (s: string) =>
			s
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, "_")
				.replace(/^_+|_+$/g, "")
				.slice(0, 48) || "note";

		const topicKey = (
			input.topicKey?.trim() ||
			`${cat.path.replace(/\//g, ".")}.${normSlug(title)}`
		).toLowerCase();

		// Find active candidate in the same topicKey or semantic duplicate in same categoryPath
		const activeRows = this.db
			.prepare(
				`SELECT * FROM brain_entries
				 WHERE status = 'active' AND (topic_key = ? OR category_path = ?)
				 ORDER BY updated_at DESC LIMIT 80`,
			)
			.all(topicKey, cat.path) as Record<string, unknown>[];

		const normalizeText = (s: string) =>
			s.toLowerCase().replace(/\s+/g, " ").trim();
		const newVec = computeLocalEmbedding(`${title} ${content}`);

		let conflictingActive: BrainEntry | null = null;
		for (const row of activeRows) {
			const candidate = this.mapBrainEntry(row);
			if (candidate.topicKey === topicKey) {
				conflictingActive = candidate;
				break;
			}
			if (normalizeText(candidate.title) === normalizeText(title)) {
				conflictingActive = candidate;
				break;
			}
			if (
				(input.entryType === "decision" || candidate.entryType === "decision") &&
				cosineSimilarity(
					newVec,
					computeLocalEmbedding(`${candidate.title} ${candidate.content}`),
				) >= 0.82
			) {
				conflictingActive = candidate;
				break;
			}
		}

		// If exact same value is already active, just refresh timestamp/source
		if (
			conflictingActive &&
			normalizeText(conflictingActive.content) === normalizeText(content)
		) {
			this.db
				.prepare(
					"UPDATE brain_entries SET updated_at = ?, event_date = ?, event_time = ? WHERE id = ?",
				)
				.run(now, eventDate, eventTime, conflictingActive.id);
			const refreshed = this.db
				.prepare("SELECT * FROM brain_entries WHERE id = ?")
				.get(conflictingActive.id) as Record<string, unknown>;
			return this.mapBrainEntry(refreshed);
		}

		let supersedesId: string | null = null;
		const resolvedTopicKey = conflictingActive?.topicKey ?? topicKey;
		if (conflictingActive) {
			supersedesId = conflictingActive.id;
			this.db
				.prepare("UPDATE brain_entries SET status = 'superseded', updated_at = ? WHERE id = ?")
				.run(now, conflictingActive.id);
			this.removeRagByFileId(`brain:${conflictingActive.id}`);
		}

		const id = input.id ?? randomUUID();
		this.db
			.prepare(
				`INSERT INTO brain_entries (
					id, category_id, category_path, topic_key, title, content, entry_type,
					status, supersedes_id, event_date, event_time, source_conversation_id,
					source_excerpt, created_at, updated_at
				) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?)`,
			)
			.run(
				id,
				cat.id,
				cat.path,
				resolvedTopicKey,
				title,
				content,
				input.entryType ?? "fact",
				supersedesId,
				eventDate,
				eventTime,
				input.sourceConversationId ?? null,
				input.sourceExcerpt ?? null,
				now,
				now,
			);

		// Auto-prune old superseded revisions (keep active + at most 2 superseded = 3 total per topic)
		const maxRevisions = Math.max(2, Math.min(4, input.maxHistoryRevisions ?? 3));
		const chainRows = this.db
			.prepare(
				`SELECT id FROM brain_entries
				 WHERE topic_key = ?
				 ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END ASC, created_at DESC`,
			)
			.all(resolvedTopicKey) as Array<{ id: string }>;
		if (chainRows.length > maxRevisions) {
			for (const stale of chainRows.slice(maxRevisions)) {
				this.removeRagByFileId(`brain:${stale.id}`);
				this.db.prepare("DELETE FROM brain_entries WHERE id = ?").run(stale.id);
			}
		}

		this.indexRagDocument({
			sourceType: "brain_entry",
			conversationId: input.sourceConversationId ?? null,
			fileId: `brain:${id}`,
			title: `[${cat.path}] ${title} (${eventDate} ${eventTime})`,
			text: `${cat.path} | ${title}: ${content} (Recorded ${eventDate} at ${eventTime})`,
		});

		const created = this.db
			.prepare("SELECT * FROM brain_entries WHERE id = ?")
			.get(id) as Record<string, unknown>;
		return this.mapBrainEntry(created);
	}

	deleteBrainEntry(id: string): void {
		this.removeRagByFileId(`brain:${id}`);
		this.db.prepare("DELETE FROM brain_entries WHERE id = ?").run(id);
	}

	upsertConversationSummary(input: {
		conversationId: string;
		title: string;
		summary: string;
		keyTopics?: string[];
	}): void {
		const now = Date.now();
		this.db
			.prepare(
				`INSERT INTO conversation_summaries (conversation_id, title, summary, key_topics_json, updated_at)
				 VALUES (?, ?, ?, ?, ?)
				 ON CONFLICT(conversation_id) DO UPDATE SET
				 title = excluded.title,
				 summary = excluded.summary,
				 key_topics_json = excluded.key_topics_json,
				 updated_at = excluded.updated_at`,
			)
			.run(
				input.conversationId,
				input.title,
				input.summary,
				JSON.stringify(input.keyTopics ?? []),
				now,
			);
	}

	listConversationSummaries(limit = 8): ConversationSummaryItem[] {
		const rows = this.db
			.prepare(
				`SELECT cs.conversation_id AS conversationId, cs.title, cs.summary,
				        cs.key_topics_json AS keyTopicsJson, cs.updated_at AS updatedAt
				 FROM conversation_summaries cs
				 JOIN conversations c ON c.id = cs.conversation_id
				 WHERE c.archived_at IS NULL
				 ORDER BY cs.updated_at DESC
				 LIMIT ?`,
			)
			.all(limit) as Array<Record<string, unknown>>;
		return rows.map((r) => {
			let keyTopics: string[] = [];
			try {
				keyTopics = JSON.parse(String(r.keyTopicsJson ?? "[]")) as string[];
			} catch {
				keyTopics = [];
			}
			return {
				conversationId: String(r.conversationId),
				title: String(r.title),
				summary: String(r.summary),
				keyTopics,
				updatedAt: Number(r.updatedAt),
			};
		});
	}

	backfillChatRag(maxMessages = 300): number {
		const missing = this.db
			.prepare(
				`SELECT m.id, m.conversation_id AS conversationId, m.role, m.blocks_json AS blocksJson,
				        c.title AS convTitle, c.project_id AS projectId
				 FROM messages m
				 JOIN conversations c ON c.id = m.conversation_id
				 WHERE NOT EXISTS (
					SELECT 1 FROM rag_chunks rc WHERE rc.file_id = ('msg:' || m.id)
				 )
				 ORDER BY m.created_at DESC
				 LIMIT ?`,
			)
			.all(maxMessages) as Array<Record<string, unknown>>;

		let indexed = 0;
		for (const row of missing) {
			try {
				const blocks = JSON.parse(String(row.blocksJson ?? "[]")) as unknown[];
				const raw = this.extractSearchText(blocks)
					.replace(/<think>[\s\S]*?<\/think>/gi, " ")
					.replace(/\s+/g, " ")
					.trim();
				if (raw.length < 16) continue;
				this.indexRagDocument({
					sourceType: "chat_message",
					projectId: (row.projectId as string | null) ?? null,
					conversationId: String(row.conversationId),
					fileId: `msg:${String(row.id)}`,
					title: `${String(row.convTitle ?? "Chat")} (${String(row.role)})`,
					text: raw,
				});
				indexed++;
			} catch {
				// skip malformed row
			}
		}
		return indexed;
	}

	private mapStudyMastery(row: Record<string, unknown>): DbStudyMastery {
		return {
			id: String(row.id),
			topic: String(row.topic),
			questionKey: String(row.question_key),
			correctCount: Number(row.correct_count ?? 0),
			wrongCount: Number(row.wrong_count ?? 0),
			streak: Number(row.streak ?? 0),
			easeFactor: Number(row.ease_factor ?? 2.5),
			intervalDays: Number(row.interval_days ?? 1),
			nextReviewAt: Number(row.next_review_at),
			lastReviewedAt: Number(row.last_reviewed_at),
			conversationId: (row.conversation_id as string | null) ?? null,
			createdAt: Number(row.created_at),
			updatedAt: Number(row.updated_at),
		};
	}

	/** SM-2-lite spaced-repetition update for quiz answers. */
	recordQuizAttempt(input: {
		topic: string;
		questionKey: string;
		correct: boolean;
		conversationId?: string | null;
	}): DbStudyMastery {
		const now = Date.now();
		const topic = input.topic.trim().slice(0, 120) || "General";
		const questionKey = input.questionKey.trim().toLowerCase().slice(0, 180) || topic.toLowerCase();
		const existingRow = this.db
			.prepare("SELECT * FROM study_mastery WHERE question_key = ?")
			.get(questionKey) as Record<string, unknown> | undefined;

		const prevCorrect = existingRow ? Number(existingRow.correct_count ?? 0) : 0;
		const prevWrong = existingRow ? Number(existingRow.wrong_count ?? 0) : 0;
		const prevStreak = existingRow ? Number(existingRow.streak ?? 0) : 0;
		const prevEase = existingRow ? Number(existingRow.ease_factor ?? 2.5) : 2.5;
		const prevInterval = existingRow ? Number(existingRow.interval_days ?? 1) : 1;

		const correctCount = input.correct ? prevCorrect + 1 : prevCorrect;
		const wrongCount = input.correct ? prevWrong : prevWrong + 1;
		const streak = input.correct ? prevStreak + 1 : 0;
		const easeFactor = input.correct
			? Math.min(3.0, Number((prevEase + 0.08).toFixed(2)))
			: Math.max(1.3, Number((prevEase - 0.2).toFixed(2)));
		const intervalDays = input.correct
			? streak === 1
				? 1
				: streak === 2
					? 3
					: Math.min(60, Math.round(prevInterval * easeFactor))
			: 0.25; // Review missed items again in 6 hours
		const nextReviewAt = now + Math.round(intervalDays * 24 * 60 * 60 * 1000);

		if (existingRow) {
			const id = String(existingRow.id);
			this.db
				.prepare(
					`UPDATE study_mastery SET
						topic = ?, correct_count = ?, wrong_count = ?, streak = ?,
						ease_factor = ?, interval_days = ?, next_review_at = ?, last_reviewed_at = ?,
						conversation_id = ?, updated_at = ?
					 WHERE id = ?`,
				)
				.run(
					topic,
					correctCount,
					wrongCount,
					streak,
					easeFactor,
					intervalDays,
					nextReviewAt,
					now,
					input.conversationId ?? (existingRow.conversation_id as string | null) ?? null,
					now,
					id,
				);
			const updated = this.db
				.prepare("SELECT * FROM study_mastery WHERE id = ?")
				.get(id) as Record<string, unknown>;
			return this.mapStudyMastery(updated);
		}

		const id = randomUUID();
		this.db
			.prepare(
				`INSERT INTO study_mastery (
					id, topic, question_key, correct_count, wrong_count, streak,
					ease_factor, interval_days, next_review_at, last_reviewed_at,
					conversation_id, created_at, updated_at
				) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.run(
				id,
				topic,
				questionKey,
				correctCount,
				wrongCount,
				streak,
				easeFactor,
				intervalDays,
				nextReviewAt,
				now,
				input.conversationId ?? null,
				now,
				now,
			);
		const inserted = this.db
			.prepare("SELECT * FROM study_mastery WHERE id = ?")
			.get(id) as Record<string, unknown>;
		return this.mapStudyMastery(inserted);
	}

	listStudyMastery(limit = 60): DbStudyMastery[] {
		const rows = this.db
			.prepare(
				`SELECT * FROM study_mastery ORDER BY next_review_at ASC, wrong_count DESC LIMIT ?`,
			)
			.all(limit) as Array<Record<string, unknown>>;
		return rows.map((r) => this.mapStudyMastery(r));
	}

	deleteStudyMastery(id: string): void {
		this.db.prepare("DELETE FROM study_mastery WHERE id = ?").run(id);
	}
}

export function chunkDocumentText(
	text: string,
	chunkSize = 1000,
	overlap = 160,
): string[] {
	const clean = text.replace(/\r\n/g, "\n").trim();
	if (!clean) return [];
	if (clean.length <= chunkSize) return [clean];

	const chunks: string[] = [];
	let start = 0;
	while (start < clean.length) {
		let end = Math.min(clean.length, start + chunkSize);
		if (end < clean.length) {
			const breakIdx = Math.max(
				clean.lastIndexOf("\n\n", end),
				clean.lastIndexOf(". ", end),
				clean.lastIndexOf("\n", end),
			);
			if (breakIdx > start + Math.floor(chunkSize * 0.45)) {
				end = breakIdx + 1;
			}
		}
		const slice = clean.slice(start, end).trim();
		if (slice) chunks.push(slice);
		if (end >= clean.length) break;
		start = Math.max(start + 1, end - overlap);
	}
	return chunks;
}

function fnv1aHash(str: string, seed = 2166136261): number {
	let h = seed >>> 0;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h = Math.imul(h, 16777619) >>> 0;
	}
	return h >>> 0;
}

/**
 * Deterministic L2-normalized local semantic feature vector (128 dims) over word
 * tokens, stemmed prefixes, and character 3-grams for zero-dependency hybrid RAG.
 */
export function computeLocalEmbedding(text: string, dims = 128): number[] {
	const vec = new Array<number>(dims).fill(0);
	const normalized = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").trim();
	if (!normalized) return vec;

	const words = normalized.split(/\s+/).filter((w) => w.length >= 2);
	for (const w of words) {
		const idx = fnv1aHash(w) % dims;
		const sign = (fnv1aHash(w, 0x9e3779b9) & 1) === 0 ? 1 : -1;
		vec[idx]! += sign * 2.0;

		if (w.length >= 5) {
			const stem = w.slice(0, Math.max(4, w.length - 2));
			vec[fnv1aHash(`s:${stem}`) % dims]! += sign * 1.1;
		}
		if (w.length >= 3 && w.length <= 24) {
			for (let i = 0; i <= w.length - 3; i++) {
				const tri = w.slice(i, i + 3);
				const tidx = fnv1aHash(`g:${tri}`) % dims;
				vec[tidx]! += 0.45;
			}
		}
	}

	let normSq = 0;
	for (let i = 0; i < dims; i++) normSq += vec[i]! * vec[i]!;
	const mag = Math.sqrt(normSq);
	if (mag > 0) {
		for (let i = 0; i < dims; i++) vec[i] = Number((vec[i]! / mag).toFixed(5));
	}
	return vec;
}

export function cosineSimilarity(a: number[], b: number[]): number {
	const len = Math.min(a.length, b.length);
	let dot = 0;
	for (let i = 0; i < len; i++) dot += (a[i] ?? 0) * (b[i] ?? 0);
	return dot;
}
