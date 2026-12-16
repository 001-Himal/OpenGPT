import { create } from "zustand";

import { getDesktopApi } from "../lib/desktop";
import type { Settings } from "../types/index";

export interface SettingsStoreState {
	settings: Settings | null;
	load: () => Promise<void>;
	save: (patch: Partial<Settings>) => Promise<void>;
}

export const useSettingsStore = create<SettingsStoreState>()((set) => ({
	settings: null,

	load: async () => {
		const settings = await getDesktopApi().getSettings();
		set({ settings });
	},

	save: async (patch: Partial<Settings>) => {
		const updated = await getDesktopApi().saveSettings(patch);
		set({ settings: updated });
	},
}));
