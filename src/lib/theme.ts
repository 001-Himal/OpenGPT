export type ThemePreference = "system" | "light" | "dark" | "oled";

export const THEME_STORAGE_KEY = "himal-theme";

/**
 * Apply a theme preference to `<html>` immediately: `dark`, `oled`, and
 * `light` toggle the matching forcing class (`.light` / `.oled` / `.dark`);
 * `system` removes all three so `prefers-color-scheme` decides.
 */
export function applyTheme(preference: string | null | undefined): void {
	if (typeof document === "undefined") return;
	const root = document.documentElement;
	root.classList.toggle("dark", preference === "dark" || preference === "oled");
	root.classList.toggle("oled", preference === "oled");
	root.classList.toggle("light", preference === "light");
	if (typeof window !== "undefined") {
		try {
			if (preference) {
				window.localStorage.setItem(THEME_STORAGE_KEY, preference);
			}
		} catch {
			// storage unavailable — class state still applies for this page
		}
	}
}

/** Read the persisted theme preference (null when unset/unavailable). */
export function readStoredTheme(): string | null {
	if (typeof window === "undefined") return null;
	try {
		return window.localStorage.getItem(THEME_STORAGE_KEY);
	} catch {
		return null;
	}
}
