"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { db } from "@/lib/database/db";
import {
	conversationToMarkdown,
	ExportImportError,
	parseExportBundle,
} from "@/lib/data/export-import";
import { downloadBlob, exportMyData } from "@/lib/data/download-export";
import { syncNow } from "@/lib/sync/client";
import { useSettingsStore } from "@/stores/settings-store";
import { Button } from "@/components/ui/button";

/**
 * Data tab (Task 10): export (JSON / Markdown), import (validated
 * client-side first, then deduped server-side), and the two-step
 * danger-zone wipe (server tombstones every row so stale devices
 * cannot resurrect it, Dexie cleared locally).
 */
export function DataTab() {
	const router = useRouter();
	const loadSettings = useSettingsStore((s) => s.load);
	const fileInputRef = useRef<HTMLInputElement>(null);
	const [status, setStatus] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [confirmingDelete, setConfirmingDelete] = useState(false);

	function clearMessages(): void {
		setStatus(null);
		setError(null);
	}

	async function handleExportJson(): Promise<void> {
		clearMessages();
		const ok = await exportMyData();
		if (!ok) {
			setError("Export failed. Please try again.");
		}
	}

	async function handleExportMarkdown(): Promise<void> {
		clearMessages();
		try {
			const res = await fetch("/api/data/export", {
				method: "GET",
				credentials: "same-origin",
				headers: { accept: "application/json" },
			});
			if (!res.ok) throw new Error("Export failed. Please try again.");
			const bundle = parseExportBundle(await res.json());
			const messagesByConversation = new Map<string, typeof bundle.data.messages>();
			for (const message of bundle.data.messages) {
				const list = messagesByConversation.get(message.conversationId) ?? [];
				list.push(message);
				messagesByConversation.set(message.conversationId, list);
			}
			const markdown = bundle.data.conversations
				.map((conversation) => {
					const messages = [
						...(messagesByConversation.get(conversation.id) ?? []),
					].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
					return conversationToMarkdown(conversation, messages);
				})
				.join("\n\n---\n\n");
			downloadBlob(
				new Blob([markdown], { type: "text/markdown;charset=utf-8" }),
				"himal-export.md",
			);
		} catch (caught) {
			setError(
				caught instanceof Error ? caught.message : "Export failed. Please try again.",
			);
		}
	}

	async function handleImportFile(file: File): Promise<void> {
		clearMessages();
		setBusy(true);
		try {
			const text = await file.text();
			let json: unknown;
			try {
				json = JSON.parse(text) as unknown;
			} catch {
				setError("Could not read that file as JSON.");
				return;
			}
			let bundle: ReturnType<typeof parseExportBundle>;
			try {
				bundle = parseExportBundle(json);
			} catch (caught) {
				setError(
					caught instanceof ExportImportError
						? caught.message
						: "Invalid export file.",
				);
				return;
			}

			const res = await fetch("/api/data/import", {
				method: "POST",
				credentials: "same-origin",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(bundle),
			});
			if (!res.ok) {
				let serverError: string | null = null;
				try {
					const data = (await res.json()) as { error?: unknown };
					if (typeof data.error === "string") serverError = data.error;
				} catch {
					// keep generic message
				}
				setError(
					serverError
						? `Import failed (${serverError}).`
						: "Import failed. Please try again.",
				);
				return;
			}
			const result = (await res.json()) as {
				imported?: number;
				skipped?: number;
			};
			const imported =
				typeof result.imported === "number" ? result.imported : 0;
			const skipped =
				typeof result.skipped === "number" ? result.skipped : 0;
			setStatus(`Imported ${imported} items, skipped ${skipped}`);
			// Import preserves original row timestamps, which may predate
			// this device's last-pull watermark; reset it so the syncNow
			// pull below re-fetches (and caches) the imported rows.
			await db.meta.put({ key: "lastPulledAt", value: 0 });
			await syncNow();
			const userId = useSettingsStore.getState().settings?.id;
			if (userId) await loadSettings(userId);
		} catch {
			setError("Import failed. Please try again.");
		} finally {
			setBusy(false);
			if (fileInputRef.current) fileInputRef.current.value = "";
		}
	}

	async function handleWipe(): Promise<void> {
		clearMessages();
		setBusy(true);
		try {
			const res = await fetch("/api/data/wipe", {
				method: "POST",
				credentials: "same-origin",
			});
			if (!res.ok) {
				setError("Could not delete your data. Please try again.");
				return;
			}
			// Server rows are tombstoned (soft-deleted with bumped
			// versions) so a stale second device's push CAS-conflicts
			// instead of resurrecting them; clear the local mirror
			// (all tables + outbox + meta) too, then leave.
			await db.conversations.clear();
			await db.messages.clear();
			await db.projects.clear();
			await db.settings.clear();
			await db.memories.clear();
			await db.outbox.clear();
			await db.meta.clear();
			router.replace("/");
		} catch {
			setError("Could not delete your data. Please try again.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="space-y-6">
			{error ? (
				<p
					role="alert"
					className="rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground"
				>
					{error}
				</p>
			) : null}
			{status ? (
				<p
					role="status"
					className="rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground"
				>
					{status}
				</p>
			) : null}

			<section>
				<h2 className="text-sm font-medium">Export</h2>
				<p className="mt-1 text-sm text-muted-foreground">
					Download everything: conversations, messages, projects and
					settings.
				</p>
				<div className="mt-3 flex flex-wrap gap-2">
					<Button
						type="button"
						variant="outline"
						onClick={() => void handleExportJson()}
					>
						Export JSON
					</Button>
					<Button
						type="button"
						variant="outline"
						onClick={() => void handleExportMarkdown()}
					>
						Export Markdown
					</Button>
				</div>
			</section>

			<section>
				<h2 className="text-sm font-medium">Import</h2>
				<p className="mt-1 text-sm text-muted-foreground">
					Import a previously exported JSON file. Items that already
					exist are skipped, never duplicated.
				</p>
				<div className="mt-3">
					<label
						htmlFor="import-file"
						className="text-sm font-medium"
					>
						Import data (.json)
					</label>
					<input
						ref={fileInputRef}
						id="import-file"
						type="file"
						accept=".json,application/json"
						disabled={busy}
						onChange={(event) => {
							const file = event.target.files?.[0];
							if (file) void handleImportFile(file);
						}}
						className="mt-2 block w-full max-w-sm text-sm text-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-background file:px-3 file:py-2 file:text-sm file:font-medium hover:file:bg-muted disabled:opacity-50"
					/>
				</div>
			</section>

			<section className="rounded-lg border border-border p-4">
				<h2 className="text-sm font-semibold">Danger zone</h2>
				<p className="mt-1 text-sm text-muted-foreground">
					Permanently delete all your conversations, messages, projects
					and settings from the database and this device. This cannot be
					undone — export first if you want a copy.
				</p>
				{confirmingDelete ? (
					<div className="mt-3 flex flex-wrap items-center gap-2">
						<span className="text-sm text-foreground">
							Delete everything?
						</span>
						<Button
							type="button"
							size="sm"
							disabled={busy}
							onClick={() => void handleWipe()}
						>
							Delete everything
						</Button>
						<Button
							type="button"
							variant="outline"
							size="sm"
							disabled={busy}
							onClick={() => setConfirmingDelete(false)}
						>
							Cancel
						</Button>
					</div>
				) : (
					<div className="mt-3">
						<Button
							type="button"
							variant="outline"
							onClick={() => {
								clearMessages();
								setConfirmingDelete(true);
							}}
						>
							Delete all my data
						</Button>
					</div>
				)}
			</section>
		</div>
	);
}
