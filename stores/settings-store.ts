import { create } from "zustand";

import { db } from "../lib/database/db";
import { enqueueOutbox } from "../lib/database/index";
import { syncNow } from "../lib/sync/client";
import type { Settings } from "../types/index";

/**
 * Cache-first settings store (Task 6 brief, R6/R7).
 *
 * `load(userId)` remembers the owner id, calls `syncNow()` (R7: never a
 * standalone flush), then reads the Dexie `settings` row (`id === userId`)
 * or null. `save(patch)` merges into the cached row keeping `version` at
 * the last server version (locally created rows start at version 0),
 * caches the row, enqueues a canonical Task 2 outbox upsert
 * (`entity: "settings"`, `entry.baseVersion` = previous cached version),
 * then `syncNow()` and re-reads the cache row into state.
 */

export interface SettingsStoreState {
	settings: Settings | null;
	load: (userId: string) => Promise<void>;
	save: (patch: Partial<Settings>) => Promise<void>;
}

let currentUserId: string | null = null;

function defaultSettings(id: string, now: number): Settings {
	return {
		id,
		theme: "system",
		customInstructions: null,
		enterToSend: true,
		defaultProviderId: null,
		defaultModelId: null,
		paidModelsEnabled: false,
		version: 0,
		createdAt: now,
		updatedAt: now,
		deletedAt: null,
	};
}

export const useSettingsStore = create<SettingsStoreState>()((set, get) => ({
	settings: null,

	load: async (userId: string) => {
		currentUserId = userId;
		await syncNow();
		const row = await db.settings.get(userId);
		set({ settings: row ?? null });
	},

	save: async (patch: Partial<Settings>) => {
		const cached = get().settings ?? undefined;
		const userId = cached?.id ?? currentUserId;
		if (!userId) return;
		currentUserId = userId;

		const now = Date.now();
		const base = cached ?? (await db.settings.get(userId));
		const baseRow = base ?? defaultSettings(userId, now);
		const row: Settings = {
			...baseRow,
			...patch,
			id: userId,
			version: baseRow.version,
			createdAt: baseRow.createdAt,
			updatedAt: now,
		};
		await db.settings.put(row);
		set({ settings: row });
		await enqueueOutbox({
			entity: "settings",
			entityId: userId,
			op: "upsert",
			payload: row,
			baseVersion: baseRow.version,
		});
		await syncNow();
		const refreshed = await db.settings.get(userId);
		if (refreshed) set({ settings: refreshed });
	},
}));
