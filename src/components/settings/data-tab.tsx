import { useRef, useState } from "react";

import {
	conversationToMarkdown,
	ExportImportError,
	parseChatGPTExport,
	parseExportBundle,
} from "@/lib/data/export-import";
import { downloadBlob, exportMyData } from "@/lib/data/download-export";
import { getDesktopApi } from "@/lib/desktop";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useUiStore } from "@/stores/ui-store";
import { Button } from "@/components/ui/button";

export function DataTab() {
	const loadSettings = useSettingsStore((s) => s.load);
	const loadAll = useChatStore((s) => s.loadAll);
	const setActiveConversationId = useUiStore((s) => s.setActiveConversationId);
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
		if (!ok) setError("Export failed. Please try again.");
	}

	async function handleExportMarkdown(): Promise<void> {
		clearMessages();
		try {
			const raw = await getDesktopApi().exportAll();
			const bundle = parseExportBundle(raw);
			const messagesByConv = new Map<string, typeof bundle.data.messages>();
			for (const message of bundle.data.messages) {
				const list = messagesByConv.get(message.conversationId) ?? [];
				list.push(message);
				messagesByConv.set(message.conversationId, list);
			}
			const markdown = bundle.data.conversations
				.map((conv) => {
					const msgs = [...(messagesByConv.get(conv.id) ?? [])].sort(
						(a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0),
					);
					return conversationToMarkdown(conv, msgs);
				})
				.join("\n\n---\n\n");
			downloadBlob(
				new Blob([markdown], { type: "text/markdown;charset=utf-8" }),
				"opengpt-export.md",
			);
		} catch (caught) {
			setError(
				caught instanceof Error ? caught.message : "Export failed.",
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
				bundle = Array.isArray(json)
					? parseChatGPTExport(json)
					: parseExportBundle(json);
			} catch (caught) {
				setError(
					caught instanceof ExportImportError
						? caught.message
						: "Invalid export file.",
				);
				return;
			}
			const result = await getDesktopApi().importBundle(bundle);
			setStatus(`Imported ${result.imported} items, skipped ${result.skipped}`);
			await loadAll();
			await loadSettings();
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
			await getDesktopApi().wipeAll();
			setActiveConversationId(null);
			await loadAll();
			await loadSettings();
			setConfirmingDelete(false);
			setStatus("All local data wiped.");
		} catch {
			setError("Could not delete your data.");
		} finally {
			setBusy(false);
		}
	}

	return (
		<div className="space-y-6">
			{error ? (
				<p role="alert" className="rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground">
					{error}
				</p>
			) : null}
			{status ? (
				<p role="status" className="rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground">
					{status}
				</p>
			) : null}

			<section>
				<h2 className="text-sm font-medium">Export</h2>
				<p className="mt-1 text-sm text-muted-foreground">
					Download all conversations, messages, projects, memories and settings from your local SQLite database.
				</p>
				<div className="mt-3 flex flex-wrap gap-2">
					<Button type="button" variant="outline" onClick={() => void handleExportJson()}>
						Export JSON
					</Button>
					<Button type="button" variant="outline" onClick={() => void handleExportMarkdown()}>
						Export Markdown
					</Button>
				</div>
			</section>

			<section>
				<h2 className="text-sm font-medium">Import</h2>
				<p className="mt-1 text-sm text-muted-foreground">
					Import an OpenGPT JSON export or an official ChatGPT{" "}
					<code className="rounded bg-muted px-1 py-0.5 text-xs">
						conversations.json
					</code>{" "}
					export. Existing items are skipped, never duplicated.
				</p>
				<div className="mt-3">
					<label htmlFor="import-file" className="text-sm font-medium">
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
					Permanently delete all conversations, messages, projects, memories and settings from your local database.
				</p>
				{confirmingDelete ? (
					<div className="mt-3 flex flex-wrap items-center gap-2">
						<span className="text-sm text-foreground">Delete everything?</span>
						<Button type="button" size="sm" disabled={busy} onClick={() => void handleWipe()}>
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
