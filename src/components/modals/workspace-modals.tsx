"use client";

import { useState } from "react";
import { ArchiveRestore, Check, Copy, Download, Trash2, X } from "lucide-react";

import { getDesktopApi } from "@/lib/desktop";
import { blocksToPlainText } from "@/components/message-renderer/block-renderer";
import { conversationToMarkdown } from "@/lib/data/export-import";
import { downloadBlob } from "@/lib/data/download-export";
import { useChatStore } from "@/stores/chat-store";
import { useUiStore } from "@/stores/ui-store";

const PROJECT_COLORS = [
	"#3b82f6",
	"#10b981",
	"#f59e0b",
	"#ec4899",
	"#8b5cf6",
	"#ef4444",
];

export function WorkspaceModals() {
	const archivedOpen = useUiStore((s) => s.archivedOpen);
	const setArchivedOpen = useUiStore((s) => s.setArchivedOpen);
	const shortcutsOpen = useUiStore((s) => s.shortcutsOpen);
	const setShortcutsOpen = useUiStore((s) => s.setShortcutsOpen);
	const newProjectOpen = useUiStore((s) => s.newProjectOpen);
	const setNewProjectOpen = useUiStore((s) => s.setNewProjectOpen);
	const shareConversationId = useUiStore((s) => s.shareConversationId);
	const setShareConversationId = useUiStore((s) => s.setShareConversationId);
	const setActiveView = useUiStore((s) => s.setActiveView);
	const setActiveConversationId = useUiStore((s) => s.setActiveConversationId);

	const conversations = useChatStore((s) => s.conversations);
	const messagesById = useChatStore((s) => s.messagesById);
	const archiveConversation = useChatStore((s) => s.archiveConversation);
	const deleteConversation = useChatStore((s) => s.deleteConversation);
	const createProject = useChatStore((s) => s.createProject);

	const [projName, setProjName] = useState("");
	const [projInstructions, setProjInstructions] = useState("");
	const [projColor, setProjColor] = useState(PROJECT_COLORS[0]!);
	const [copiedShare, setCopiedShare] = useState(false);

	const archivedList = conversations.filter((c) => c.archivedAt != null);
	const shareConv = shareConversationId
		? conversations.find((c) => c.id === shareConversationId)
		: null;
	const shareMessages = shareConversationId
		? messagesById[shareConversationId] ?? []
		: [];

	const handleCopyTranscript = async () => {
		if (!shareConv) return;
		const md = conversationToMarkdown(shareConv, shareMessages);
		try {
			await navigator.clipboard.writeText(md);
			setCopiedShare(true);
			window.setTimeout(() => setCopiedShare(false), 1500);
		} catch {
			// ignore
		}
	};

	const handleDownloadMd = async () => {
		if (!shareConv) return;
		const md = conversationToMarkdown(shareConv, shareMessages);
		const fileName = `${shareConv.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "chat"}.md`;
		try {
			await getDesktopApi().saveFile(fileName, md);
		} catch {
			downloadBlob(
				new Blob([md], { type: "text/markdown;charset=utf-8" }),
				fileName,
			);
		}
	};

	return (
		<>
			{/* Archived chats modal */}
			{archivedOpen ? (
				<div
					role="dialog"
					aria-modal="true"
					aria-label="Archived chats"
					className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
					onClick={() => setArchivedOpen(false)}
				>
					<div
						className="w-full max-w-lg rounded-2xl border border-[var(--popover-border)] bg-[var(--surface-popover)] p-5 shadow-2xl"
						onClick={(e) => e.stopPropagation()}
					>
						<div className="flex items-center justify-between border-b border-border pb-3">
							<h2 className="text-base font-semibold">Archived chats</h2>
							<button
								type="button"
								aria-label="Close"
								onClick={() => setArchivedOpen(false)}
								className="rounded-lg p-1 text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground"
							>
								<X className="size-4" />
							</button>
						</div>
						<div className="mt-3 max-h-[55vh] overflow-y-auto">
							{archivedList.length === 0 ? (
								<p className="py-8 text-center text-sm text-muted-foreground">
									No archived conversations.
								</p>
							) : (
								<ul className="space-y-1.5">
									{archivedList.map((conv) => (
										<li
											key={conv.id}
											className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2"
										>
											<button
												type="button"
												onClick={() => {
													setArchivedOpen(false);
													setActiveConversationId(conv.id);
												}}
												className="min-w-0 flex-1 truncate text-left text-sm font-medium hover:underline"
											>
												{conv.title}
											</button>
											<div className="flex items-center gap-1">
												<button
													type="button"
													title="Unarchive"
													onClick={() =>
														void archiveConversation(conv.id, false)
													}
													className="rounded-lg p-1.5 text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground"
												>
													<ArchiveRestore className="size-4" />
												</button>
												<button
													type="button"
													title="Delete"
													onClick={() => void deleteConversation(conv.id)}
													className="rounded-lg p-1.5 text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
												>
													<Trash2 className="size-4" />
												</button>
											</div>
										</li>
									))}
								</ul>
							)}
						</div>
					</div>
				</div>
			) : null}

			{/* Keyboard shortcuts modal */}
			{shortcutsOpen ? (
				<div
					role="dialog"
					aria-modal="true"
					aria-label="Keyboard shortcuts"
					className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
					onClick={() => setShortcutsOpen(false)}
				>
					<div
						className="w-full max-w-md rounded-2xl border border-[var(--popover-border)] bg-[var(--surface-popover)] p-5 shadow-2xl"
						onClick={(e) => e.stopPropagation()}
					>
						<div className="flex items-center justify-between border-b border-border pb-3">
							<h2 className="text-base font-semibold">Keyboard shortcuts</h2>
							<button
								type="button"
								aria-label="Close"
								onClick={() => setShortcutsOpen(false)}
								className="rounded-lg p-1 text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground"
							>
								<X className="size-4" />
							</button>
						</div>
						<ul className="mt-4 space-y-2.5 text-sm">
							{[
								{ label: "Search chats", keys: "Ctrl + K" },
								{ label: "Switch model", keys: "Ctrl + Shift + M" },
								{ label: "Open Brain Chat", keys: "Ctrl + Shift + B" },
								{ label: "Send message", keys: "Enter" },
								{ label: "New line in composer", keys: "Shift + Enter" },
								{ label: "Close modal", keys: "Esc" },
							].map((row) => (
								<li
									key={row.label}
									className="flex items-center justify-between text-foreground"
								>
									<span className="text-muted-foreground">{row.label}</span>
									<kbd className="rounded-md border border-border bg-muted px-2 py-0.5 font-mono text-xs">
										{row.keys}
									</kbd>
								</li>
							))}
						</ul>
					</div>
				</div>
			) : null}

			{/* New project modal */}
			{newProjectOpen ? (
				<div
					role="dialog"
					aria-modal="true"
					aria-label="New project"
					className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
					onClick={() => setNewProjectOpen(false)}
				>
					<form
						onSubmit={async (e) => {
							e.preventDefault();
							if (!projName.trim()) return;
							const created = await createProject({
								name: projName,
								instructions: projInstructions,
								color: projColor,
							});
							setProjName("");
							setProjInstructions("");
							setNewProjectOpen(false);
							setActiveView("project", created.id);
						}}
						className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--popover-border)] bg-[var(--surface-popover)] p-5 shadow-2xl"
						onClick={(e) => e.stopPropagation()}
					>
						<div className="flex items-center justify-between">
							<h2 className="text-base font-semibold">Create project</h2>
							<button
								type="button"
								aria-label="Close"
								onClick={() => setNewProjectOpen(false)}
								className="rounded-lg p-1 text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground"
							>
								<X className="size-4" />
							</button>
						</div>
						<div className="space-y-1.5">
							<label htmlFor="proj-name" className="text-xs font-medium text-muted-foreground">
								Project name
							</label>
							<input
								id="proj-name"
								type="text"
								autoFocus
								required
								value={projName}
								onChange={(e) => setProjName(e.target.value)}
								placeholder="e.g. Exam Prep, Startup, Research"
								className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-foreground/20"
							/>
						</div>
						<div className="space-y-1.5">
							<label htmlFor="proj-inst" className="text-xs font-medium text-muted-foreground">
								Project instructions (optional)
							</label>
							<textarea
								id="proj-inst"
								rows={3}
								value={projInstructions}
								onChange={(e) => setProjInstructions(e.target.value)}
								placeholder="Instructions shared across all chats in this project…"
								className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-foreground/20"
							/>
						</div>
						<div className="flex items-center gap-2">
							<span className="text-xs text-muted-foreground">Color:</span>
							{PROJECT_COLORS.map((c) => (
								<button
									key={c}
									type="button"
									aria-label={`Color ${c}`}
									onClick={() => setProjColor(c)}
									className={`size-5 rounded-full transition-transform ${projColor === c ? "scale-125 ring-2 ring-foreground" : ""}`}
									style={{ backgroundColor: c }}
								/>
							))}
						</div>
						<div className="flex justify-end gap-2 pt-1">
							<button
								type="button"
								onClick={() => setNewProjectOpen(false)}
								className="rounded-xl border border-border px-4 py-2 text-xs font-medium text-foreground hover:bg-[var(--sidebar-hover)]"
							>
								Cancel
							</button>
							<button
								type="submit"
								disabled={!projName.trim()}
								className="rounded-xl bg-foreground px-4 py-2 text-xs font-medium text-background disabled:opacity-40"
							>
								Create project
							</button>
						</div>
					</form>
				</div>
			) : null}

			{/* Share / Export chat modal */}
			{shareConv ? (
				<div
					role="dialog"
					aria-modal="true"
					aria-label="Share chat"
					className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
					onClick={() => setShareConversationId(null)}
				>
					<div
						className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--popover-border)] bg-[var(--surface-popover)] p-5 shadow-2xl"
						onClick={(e) => e.stopPropagation()}
					>
						<div className="flex items-center justify-between">
							<h2 className="text-base font-semibold">Share chat</h2>
							<button
								type="button"
								aria-label="Close"
								onClick={() => setShareConversationId(null)}
								className="rounded-lg p-1 text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground"
							>
								<X className="size-4" />
							</button>
						</div>
						<p className="text-xs text-muted-foreground">
							Export or copy the full conversation transcript for{" "}
							<span className="font-medium text-foreground">
								{shareConv.title}
							</span>
							.
						</p>
						<div className="max-h-36 overflow-y-auto rounded-xl border border-border bg-background p-3 text-xs text-muted-foreground">
							{shareMessages.length === 0
								? "Open this conversation first to load messages, or export from Settings."
								: shareMessages
										.map(
											(m) =>
												`${m.role.toUpperCase()}: ${blocksToPlainText(m.blocks).slice(0, 140)}`,
										)
										.join("\n\n")}
						</div>
						<div className="flex flex-wrap gap-2">
							<button
								type="button"
								onClick={() => void handleCopyTranscript()}
								className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-foreground px-4 py-2 text-xs font-medium text-background hover:opacity-90"
							>
								{copiedShare ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
								<span>{copiedShare ? "Copied Markdown" : "Copy Markdown"}</span>
							</button>
							<button
								type="button"
								onClick={() => void handleDownloadMd()}
								className="inline-flex items-center justify-center gap-2 rounded-xl border border-border px-4 py-2 text-xs font-medium text-foreground hover:bg-[var(--sidebar-hover)]"
							>
								<Download className="size-3.5" />
								<span>.md</span>
							</button>
						</div>
					</div>
				</div>
			) : null}
		</>
	);
}
