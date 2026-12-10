"use client";

import { useEffect, type ReactNode } from "react";

import { applyTheme, readStoredTheme } from "@/lib/theme";
import { useAuthStore } from "@/stores/auth-store";

/**
 * Root client providers (Task 7 brief): refreshes the auth session once on
 * mount. AuthGuard also refreshes on mount, so guarded pages stay correct
 * even if this runs first / concurrently (idempotent get-session).
 *
 * Task 10 theme plumbing: applies the persisted `himal-theme` class on
 * mount (before auth/settings load, avoiding a theme flash); the
 * settings page effect re-syncs the class from the server settings row.
 */
export function Providers({ children }: { children: ReactNode }) {
	const refresh = useAuthStore((s) => s.refresh);

	useEffect(() => {
		applyTheme(readStoredTheme());
		void refresh();
	}, [refresh]);

	return <>{children}</>;
}
