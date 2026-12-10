"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { useAuthStore } from "@/stores/auth-store";

/**
 * Auth gate for `/` and `/chat/[id]` (Task 7 brief): refreshes the session
 * on mount; while loading renders a simple centered "Loading…" shell (no
 * flash of protected content); signed-out redirects to /sign-in.
 */
export function AuthGuard({ children }: { children: ReactNode }) {
	const router = useRouter();
	const user = useAuthStore((s) => s.user);
	const loading = useAuthStore((s) => s.loading);
	const refresh = useAuthStore((s) => s.refresh);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	useEffect(() => {
		if (!loading && !user) {
			router.replace("/sign-in");
		}
	}, [loading, user, router]);

	if (loading || !user) {
		return (
			<div className="flex min-h-dvh items-center justify-center bg-background text-foreground">
				<p className="text-sm text-muted-foreground">Loading…</p>
			</div>
		);
	}

	return <>{children}</>;
}
