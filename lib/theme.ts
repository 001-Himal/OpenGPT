export type ThemePreference = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "himal-theme";

/**
 * Apply a theme preference to `<html>` immediately: `dark`/`light`
 * toggle the matching forcing class (`.light` wins over the OS dark
 * media query — see app/globals.css), `system` (or anything unknown)
 * removes both so `prefers-color-scheme` decides. The preference is
 * also persisted to localStorage so `components/providers.tsx` can
 * apply it before auth/settings load (no theme flash).
 */
export function applyTheme(preference: string | null | undefined): void {
	if (typeof document === "undefined") return;
	const root = document.documentElement;
	root.classList.toggle("dark", preference === "dark");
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
