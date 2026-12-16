"use client";

import { useState } from "react";
import { Check, Code2, Copy, Download, Eye, Sparkles, X } from "lucide-react";

import { Response } from "@/components/ai-elements/response";
import { getDesktopApi } from "@/lib/desktop";
import { useChatStore } from "@/stores/chat-store";
import { useUiStore } from "@/stores/ui-store";

export interface CanvasPanelProps {
	activeConversationId?: string;
}

/**
 * ChatGPT-style side-by-side Canvas workspace for writing and code.
 * Allows live editing, markdown/code preview, download, and one-click
 * AI refinement prompts sent back into the active conversation.
 */
export function CanvasPanel({ activeConversationId }: CanvasPanelProps) {
	const canvas = useUiStore((s) => s.canvas);
	const updateCanvas = useUiStore((s) => s.updateCanvas);
	const closeCanvas = useUiStore((s) => s.closeCanvas);
	const sendMessage = useChatStore((s) => s.sendMessage);
	const [copied, setCopied] = useState(false);

	if (!canvas.open) return null;

	const handleCopy = async () => {
		try {
			await navigator.clipboard.writeText(canvas.content);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1500);
		} catch {
			// ignore
		}
	};

	const handleDownload = async () => {
		const ext =
			canvas.language === "python"
				? "py"
				: canvas.language === "typescript"
					? "ts"
					: canvas.language === "javascript"
						? "js"
						: canvas.language === "html"
							? "html"
							: "md";
		const defaultName = `${canvas.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "canvas"}.${ext}`;
		await getDesktopApi().saveFile(defaultName, canvas.content);
	};

	const askAiEdit = (instruction: string) => {
		if (!activeConversationId || !canvas.content.trim()) return;
		void sendMessage(
			activeConversationId,
			`${instruction}\n\n\`\`\`${canvas.language}\n${canvas.content}\n\`\`\``,
		);
	};

	return (
		<aside
			aria-label="Canvas workspace"
			className="flex h-full w-full flex-col border-l border-border bg-background lg:w-[46%] lg:min-w-[420px]"
		>
			<div className="flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-border px-3.5">
				<input
					type="text"
					value={canvas.title}
					onChange={(e) => updateCanvas({ title: e.target.value })}
					aria-label="Canvas title"
					className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-foreground focus:outline-none"
				/>
				<div className="flex items-center gap-1">
					<button
						type="button"
						onClick={() =>
							updateCanvas({
								viewMode: canvas.viewMode === "edit" ? "preview" : "edit",
							})
						}
						className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
					>
						{canvas.viewMode === "edit" ? (
							<>
								<Eye className="size-3.5" />
								<span>Preview</span>
							</>
						) : (
							<>
								<Code2 className="size-3.5" />
								<span>Edit</span>
							</>
						)}
					</button>
					<button
						type="button"
						onClick={() => void handleCopy()}
						aria-label="Copy canvas"
						title="Copy"
						className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
					>
						{copied ? <Check className="size-4" /> : <Copy className="size-4" />}
					</button>
					<button
						type="button"
						onClick={handleDownload}
						aria-label="Download canvas"
						title="Download"
						className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
					>
						<Download className="size-4" />
					</button>
					<button
						type="button"
						onClick={closeCanvas}
						aria-label="Close canvas"
						title="Close"
						className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
					>
						<X className="size-4" />
					</button>
				</div>
			</div>

			<div className="min-h-0 flex-1 overflow-y-auto p-4">
				{canvas.viewMode === "preview" ? (
					canvas.language === "markdown" || canvas.language === "text" ? (
						<div className="prose-sm max-w-none text-[15px] leading-7 text-foreground">
							<Response>{canvas.content || "_Empty canvas_"}</Response>
						</div>
					) : (
						<Response>
							{`\`\`\`${canvas.language}\n${canvas.content}\n\`\`\``}
						</Response>
					)
				) : (
					<textarea
						value={canvas.content}
						onChange={(e) => updateCanvas({ content: e.target.value })}
						placeholder="Write or paste code / prose here, or click 'Open in Canvas' on any message…"
						aria-label="Canvas content"
						className="h-full min-h-[320px] w-full resize-none bg-transparent font-mono text-[13.5px] leading-6 text-foreground placeholder:text-muted-foreground focus:outline-none"
					/>
				)}
			</div>

			{activeConversationId ? (
				<div className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-border px-3.5 py-2.5">
					<span className="mr-1 inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
						<Sparkles className="size-3" />
						Quick edit:
					</span>
					{[
						{ label: "Polish writing", prompt: "Polish and improve clarity of this:" },
						{ label: "Make concise", prompt: "Make this more concise:" },
						{ label: "Fix & review", prompt: "Review and fix any issues in this:" },
					].map((action) => (
						<button
							key={action.label}
							type="button"
							disabled={!canvas.content.trim()}
							onClick={() => askAiEdit(action.prompt)}
							className="rounded-full border border-border px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-[var(--sidebar-hover)] disabled:opacity-40"
						>
							{action.label}
						</button>
					))}
				</div>
			) : null}
		</aside>
	);
}
