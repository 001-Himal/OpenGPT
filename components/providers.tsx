"use client";

import { useEffect, type ReactNode } from "react";

import { useAuthStore } from "@/stores/auth-store";

/**
 * Root client providers (Task 7 brief): refreshes the auth session once on
 * mount. AuthGuard also refreshes on mount, so guarded pages stay correct
 * even if this runs first / concurrently (idempotent get-session).
 */
export function Providers({ children }: { children: ReactNode }) {
	const refresh = useAuthStore((s) => s.refresh);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	return <>{children}</>;
}
