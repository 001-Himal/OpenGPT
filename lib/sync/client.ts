import { db as singletonDb, type HimalDb, type OutboxEntry } from "../database/db";
import type {
	AppliedEntry,
	ConflictEntry,
	DeleteOp,
	PushBody,
	PullResponse,
} from "./protocol";

/**
 * Sync client (Task 5 brief): Dexie outbox -> push (version-checked) ->
 * server; pull (since) -> Dexie cache. Server-wins on version conflict.
 *
 * Injectable via `{ db?, fetchFn? }` (defaults: the singleton Dexie `db`
 * and global `fetch`) so tests can run two fake devices against the
 * server core with a fake fetch. Both spellings of the outbox contract
 * are accepted: the Task 2 entry shape
 * `{entity:'conversations'|'messages'|'projects'|'settings', ..., baseVersion}`
 * (plural entity names, baseVersion on the entry) and the brief's
 * singular entity names (`'conversation'|'message'|'project'|'settings'`)
 * with `payload.baseVersion`. BaseVersion resolution order:
 * entry.baseVersion ?? payload.baseVersion ?? payload.version ?? 0.
 *
 * Task 6 store usage (exact signatures):
 *   const sync = createSyncClient({ db?, fetchFn? }); // or standalone fns
 *   await sync.flushOutbox(); // -> {ok:true, applied, conflicts} | {ok:false, error}
 *   await sync.pullNow();     // -> {ok:true, conversations, messages, projects, settings, serverTime} | {ok:false, error}
 *   await sync.syncNow();     // -> {ok, flush, pull, error?} (pull only when flush ok)
 * Standalone `flushOutbox(opts?)` / `pullNow(opts?)` / `syncNow(opts?)`
 * with the same shapes are exported too.
 *
 * Note (fix round 1): on a successful flush, each applied row's cached
 * `version` is bumped to the server version WHEN the cache row still
 * matches the flushed payload snapshot (`version`+`updatedAt` equal) —
 * so a standalone flush-then-edit deriving baseVersion from cache does
 * not self-conflict. syncNow()'s pull still refreshes everything else
 * (incl. server `updatedAt`).
 */

export interface SyncClientOptions {
	db?: HimalDb;
	fetchFn?: typeof fetch;
}

export type FlushResult =
	| { ok: true; applied: AppliedEntry[]; conflicts: ConflictEntry[] }
	| { ok: false; error: string };

export type PullResult =
	| {
			ok: true;
			conversations: number;
			messages: number;
			projects: number;
			settings: number;
			serverTime: number;
	  }
	| { ok: false; error: string };

export interface SyncNowResult {
	ok: boolean;
	flush: FlushResult;
	pull: PullResult | null;
	error?: string;
}

export interface SyncClient {
	flushOutbox(): Promise<FlushResult>;
	pullNow(): Promise<PullResult>;
	syncNow(): Promise<SyncNowResult>;
}

type SyncTable = "conversations" | "messages" | "projects" | "settings";

function resolveDb(options?: SyncClientOptions): HimalDb {
	return options?.db ?? singletonDb;
}

function resolveFetch(options?: SyncClientOptions): typeof fetch {
	if (options?.fetchFn) return options.fetchFn;
	return (input, init) => fetch(input, init);
}

function normalizeEntity(entity: string): SyncTable | null {
	switch (entity) {
		case "conversation":
		case "conversations":
			return "conversations";
		case "message":
		case "messages":
			return "messages";
		case "project":
		case "projects":
			return "projects";
		case "setting":
		case "settings":
			return "settings";
		default:
			return null;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deriveBaseVersion(entry: OutboxEntry): number {
	const candidates: unknown[] = [
		entry.baseVersion,
		isRecord(entry.payload) ? entry.payload.baseVersion : undefined,
		isRecord(entry.payload) ? entry.payload.version : undefined,
	];
	for (const candidate of candidates) {
		if (
			typeof candidate === "number" &&
			Number.isFinite(candidate) &&
			candidate >= 0
		) {
			return Math.floor(candidate);
		}
	}
	return 0;
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Strip the push-only `baseVersion` field before storing a cache row. */
function toCacheRow(row: unknown): Record<string, unknown> {
	if (!isRecord(row)) return {};
	const { baseVersion: _ignored, ...rest } = row;
	return rest;
}

async function applyRowToCache(
	deviceDb: HimalDb,
	table: string,
	row: unknown,
): Promise<void> {
	if (!isRecord(row) || typeof row.id !== "string") return;
	const cacheRow = toCacheRow(row);
	const tombstoned = cacheRow.deletedAt != null;
	switch (table) {
		case "conversations":
			if (tombstoned) {
				await deviceDb.conversations.delete(row.id);
				// Cascade (Issue 2): a conversation tombstone also purges
				// its cached messages, even if their own tombstones are
				// outside this pull window.
				await deviceDb.messages
					.where("conversationId")
					.equals(row.id)
					.delete();
			} else await deviceDb.conversations.put(cacheRow as never);
			return;
		case "messages":
			if (tombstoned) await deviceDb.messages.delete(row.id);
			else await deviceDb.messages.put(cacheRow as never);
			return;
		case "projects":
			if (tombstoned) await deviceDb.projects.delete(row.id);
			else await deviceDb.projects.put(cacheRow as never);
			return;
		case "settings":
			if (tombstoned) await deviceDb.settings.delete(row.id);
			else await deviceDb.settings.put(cacheRow as never);
			return;
		default:
			return;
	}
}

/**
 * Bump the cached version of an applied row to the server version, but
 * ONLY when the cache row still matches the flushed payload snapshot
 * (both `version` and `updatedAt` equal). An interim local edit changes
 * those fields, so such rows are left alone for the next flush/pull.
 * Absent-delete no-ops (version 0) never bump.
 */
async function bumpCachedVersion(
	deviceDb: HimalDb,
	appliedEntry: AppliedEntry,
	snapshots: Map<string, Record<string, unknown>>,
): Promise<void> {
	if (appliedEntry.version <= 0) return;
	const snapshot = snapshots.get(`${appliedEntry.table}:${appliedEntry.id}`);
	if (!snapshot) return;
	const snapshotVersion = snapshot.version;
	const snapshotUpdatedAt = snapshot.updatedAt;
	if (
		typeof snapshotVersion !== "number" ||
		typeof snapshotUpdatedAt !== "number"
	) {
		return;
	}
	const matches = (cached: { version: number; updatedAt: number }): boolean =>
		cached.version === snapshotVersion &&
		cached.updatedAt === snapshotUpdatedAt;
	switch (appliedEntry.table) {
		case "conversations": {
			const cached = await deviceDb.conversations.get(appliedEntry.id);
			if (cached && matches(cached)) {
				await deviceDb.conversations.put({
					...cached,
					version: appliedEntry.version,
				});
			}
			return;
		}
		case "messages": {
			const cached = await deviceDb.messages.get(appliedEntry.id);
			if (cached && matches(cached)) {
				await deviceDb.messages.put({
					...cached,
					version: appliedEntry.version,
				});
			}
			return;
		}
		case "projects": {
			const cached = await deviceDb.projects.get(appliedEntry.id);
			if (cached && matches(cached)) {
				await deviceDb.projects.put({
					...cached,
					version: appliedEntry.version,
				});
			}
			return;
		}
		case "settings": {
			const cached = await deviceDb.settings.get(appliedEntry.id);
			if (cached && matches(cached)) {
				await deviceDb.settings.put({
					...cached,
					version: appliedEntry.version,
				});
			}
			return;
		}
	}
}

async function readJsonSafe(res: Response): Promise<unknown> {
	try {
		if (typeof res.json === "function") return await res.json();
	} catch {
		// fall through
	}
	return null;
}

async function flushOutboxImpl(options?: SyncClientOptions): Promise<FlushResult> {
	const deviceDb = resolveDb(options);
	const fetchFn = resolveFetch(options);

	const pending = await deviceDb.outbox.orderBy("seq").toArray();
	if (pending.length === 0) {
		return { ok: true, applied: [], conflicts: [] };
	}

	// Group by entity+entityId keeping the LATEST op per row. Unsupported
	// entities (e.g. memories, later tasks) are left in the outbox intact.
	const latestByKey = new Map<string, OutboxEntry>();
	const supportedSeqs: number[] = [];
	for (const entry of pending) {
		const table = normalizeEntity(entry.entity);
		if (!table) continue;
		if (typeof entry.seq === "number") supportedSeqs.push(entry.seq);
		latestByKey.set(`${table}:${entry.entityId}`, entry);
	}

	if (latestByKey.size === 0) {
		// Only unsupported entities pending — nothing to push, leave intact.
		return { ok: true, applied: [], conflicts: [] };
	}

	const upserts: PushBody["upserts"] = {
		conversations: [],
		messages: [],
		projects: [],
		settings: null,
	};
	const deletes: DeleteOp[] = [];
	// Flushed payload snapshots, keyed `${table}:${id}` — used after a
	// successful push to bump cached versions only for rows the cache
	// still matches (no interim local edit overwrote them meanwhile).
	const snapshots = new Map<string, Record<string, unknown>>();

	for (const entry of latestByKey.values()) {
		const table = normalizeEntity(entry.entity);
		if (!table) continue;
		if (isRecord(entry.payload)) {
			snapshots.set(`${table}:${entry.entityId}`, entry.payload);
		}
		if (entry.op === "delete") {
			if (table === "settings") continue; // settings deletes not in protocol
			deletes.push({
				table,
				id: entry.entityId,
				baseVersion: deriveBaseVersion(entry),
			});
			continue;
		}
		const payload = isRecord(entry.payload) ? entry.payload : {};
		const row = { ...payload, baseVersion: deriveBaseVersion(entry) };
		if (table === "settings") {
			upserts.settings = row as never;
		} else if (upserts[table]) {
			upserts[table]?.push(row as never);
		}
	}

	const body: PushBody = { upserts, deletes };

	let res: Response;
	try {
		res = await fetchFn("/api/sync/push", {
			method: "POST",
			credentials: "same-origin",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		});
	} catch (error) {
		return { ok: false, error: errorMessage(error) };
	}

	if (!res.ok) {
		const data = await readJsonSafe(res);
		const serverError = isRecord(data) && typeof data.error === "string" ? data.error : null;
		return {
			ok: false,
			error: serverError ?? `sync push failed (${res.status})`,
		};
	}

	const data = await readJsonSafe(res);
	const result = isRecord(data) ? data : {};
	const applied = (Array.isArray(result.applied) ? result.applied : []) as AppliedEntry[];
	const conflicts = (Array.isArray(result.conflicts)
		? result.conflicts
		: []) as ConflictEntry[];

	// Clear seqs of all grouped ops (incl. superseded) read at flush start;
	// entries enqueued during the fetch keep their (newer) seqs.
	if (supportedSeqs.length > 0) {
		await deviceDb.outbox.bulkDelete(supportedSeqs);
	}

	// Bump cached versions for applied rows the cache still matches the
	// flushed snapshot for (before conflicts, which always win).
	for (const appliedEntry of applied) {
		await bumpCachedVersion(deviceDb, appliedEntry, snapshots);
	}

	// Server wins: overwrite cache with each conflict's server row.
	for (const conflict of conflicts) {
		await applyRowToCache(deviceDb, conflict.table, conflict.serverRow);
	}

	return { ok: true, applied, conflicts };
}

async function pullNowImpl(options?: SyncClientOptions): Promise<PullResult> {
	const deviceDb = resolveDb(options);
	const fetchFn = resolveFetch(options);

	const meta = await deviceDb.meta.get("lastPulledAt");
	const rawSince = meta?.value;
	const since =
		typeof rawSince === "number" && Number.isFinite(rawSince) && rawSince >= 0
			? Math.floor(rawSince)
			: 0;

	let res: Response;
	try {
		res = await fetchFn(`/api/sync/pull?since=${since}`, {
			method: "GET",
			credentials: "same-origin",
			headers: { accept: "application/json" },
		});
	} catch (error) {
		return { ok: false, error: errorMessage(error) };
	}

	if (!res.ok) {
		const data = await readJsonSafe(res);
		const serverError = isRecord(data) && typeof data.error === "string" ? data.error : null;
		return {
			ok: false,
			error: serverError ?? `sync pull failed (${res.status})`,
		};
	}

	const data = await readJsonSafe(res);
	if (!isRecord(data)) {
		return { ok: false, error: "sync pull returned an invalid response" };
	}
	const pull = data as unknown as PullResponse;
	const conversations = Array.isArray(pull.conversations) ? pull.conversations : [];
	const messages = Array.isArray(pull.messages) ? pull.messages : [];
	const projects = Array.isArray(pull.projects) ? pull.projects : [];
	const settings = pull.settings ?? null;
	const serverTime =
		typeof pull.serverTime === "number" && Number.isFinite(pull.serverTime)
			? pull.serverTime
			: Date.now();

	for (const row of projects) await applyRowToCache(deviceDb, "projects", row);
	for (const row of conversations) await applyRowToCache(deviceDb, "conversations", row);
	for (const row of messages) await applyRowToCache(deviceDb, "messages", row);
	if (settings) await applyRowToCache(deviceDb, "settings", settings);

	await deviceDb.meta.put({ key: "lastPulledAt", value: serverTime });

	return {
		ok: true,
		conversations: conversations.length,
		messages: messages.length,
		projects: projects.length,
		settings: settings ? 1 : 0,
		serverTime,
	};
}

async function syncNowImpl(options?: SyncClientOptions): Promise<SyncNowResult> {
	const flush = await flushOutboxImpl(options);
	if (!flush.ok) {
		// Network failure with pending outbox: pull would fail too — skip it.
		// (An empty outbox flushes ok:true without fetching, so pull runs.)
		return { ok: false, flush, pull: null, error: flush.error };
	}
	const pull = await pullNowImpl(options);
	if (!pull.ok) {
		return { ok: false, flush, pull, error: pull.error };
	}
	return { ok: true, flush, pull };
}

export function createSyncClient(options: SyncClientOptions = {}): SyncClient {
	return {
		flushOutbox: () => flushOutboxImpl(options),
		pullNow: () => pullNowImpl(options),
		syncNow: () => syncNowImpl(options),
	};
}

export function flushOutbox(options?: SyncClientOptions): Promise<FlushResult> {
	return flushOutboxImpl(options);
}

export function pullNow(options?: SyncClientOptions): Promise<PullResult> {
	return pullNowImpl(options);
}

export function syncNow(options?: SyncClientOptions): Promise<SyncNowResult> {
	return syncNowImpl(options);
}
