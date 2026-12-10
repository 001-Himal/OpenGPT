"use client";

import { useEffect, useState } from "react";
import Dexie from "dexie";

import { db } from "@/lib/database/db";
import { exportMyData } from "@/lib/data/download-export";
import { Button } from "@/components/ui/button";

/**
 * Local-cache recovery banner (Task 10), rendered at the top of the
 * AppShell main column. On mount it tries to open the Dexie cache: if
 * that fails, cloud data is still safe on the server, so the banner
 * offers exporting it and resetting the local cache (delete + reload).
 * A >90% storage estimate shows a warning-only banner (no actions).
 * Renders null when the cache is healthy.
 */
type BannerState = "ok" | "failed" | "quota";

export function DataRecoveryBanner() {
	const [state, setState] = useState<BannerState>("ok");

	useEffect(() => {
		let cancelled = false;
		(async () => {
			try {
				await db.open();
			} catch {
				if (!cancelled) setState("failed");
				return;
			}
			try {
				const estimate = await navigator.storage?.estimate();
				if (
					!cancelled &&
					estimate &&
					typeof estimate.quota === "number" &&
					estimate.quota > 0 &&
					typeof estimate.usage === "number" &&
					(estimate.usage / estimate.quota) * 100 > 90
				) {
					setState("quota");
				}
			} catch {
				// estimate unavailable — cache opened fine, nothing to show
			}
		})();
		return () => {
			cancelled = true;
		};
	}, []);

	async function handleResetCache(): Promise<void> {
		try {
			await Dexie.delete(db.name);
			window.location.reload();
		} catch {
			// Delete failed: keep the banner (and its guidance) on screen.
		}
	}

	if (state === "failed") {
		return (
			<div
				role="alert"
				className="flex flex-wrap items-center gap-2 border-b border-border bg-muted px-4 py-2 text-sm text-foreground"
			>
				<span className="min-w-0 flex-1">
					Local cache unavailable. Your cloud data is safe.
				</span>
				<Button
					type="button"
					variant="outline"
					size="sm"
					onClick={() => void exportMyData()}
				>
					Export my data
				</Button>
				<Button
					type="button"
					size="sm"
					onClick={() => void handleResetCache()}
				>
					Reset local cache
				</Button>
			</div>
		);
	}

	if (state === "quota") {
		return (
			<p
				role="status"
				className="border-b border-border bg-muted px-4 py-2 text-sm text-foreground"
			>
				Local storage is almost full (over 90% used). Consider exporting
				your data from Settings before it fills up.
			</p>
		);
	}

	return null;
}
