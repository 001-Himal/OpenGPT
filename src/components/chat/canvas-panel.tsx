"use client";

import { useMemo, useState } from "react";
import {
	Check,
	Code2,
	Copy,
	Download,
	Eye,
	GitCompareArrows,
	Sparkles,
	X,
} from "lucide-react";

import { Response } from "@/components/ai-elements/response";
import { getDesktopApi } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import { useUiStore } from "@/stores/ui-store";

export interface CanvasPanelProps {
	activeConversationId?: string;
}

interface DiffLine {
	kind: "same" | "add" | "remove";
	text: string;
}

function computeSimpleLineDiff(before: string, after: string): DiffLine[] {
	const a = before.replace(/\r\n/g, "\n").split("\n");
	const b = after.replace(/\r\n/g, "\n").split("\n");
	const m = a.length;
	const n = b.length;

	// Guard against giant buffers — fall back to simple grouped compare
	if (m * n > 90_000) {
		const out: DiffLine[] = [];
		for (const line of a) out.push({ kind: "remove", text: line });
		for (const line of b) out.push({ kind: "add", text: line });
		return out;
	}

	const dp: number[][] = Array.from({ length: m + 1 }, () =>
		new Array<number>(n + 1).fill(0),
	);
	for (let i = m - 1; i >= 0; i--) {
		for (let j = n - 1; j >= 0; j--) {
			dp[i]![j] =
				a[i] === b[j]
					? dp[i + 1]![j + 1]! + 1
					: Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
		}
	}

	const out: DiffLine[] = [];
	let i = 0;
	let j = 0;
	while (i < m && j < n) {
		if (a[i] === b[j]) {
			out.push({ kind: "same", text: a[i]! });
			i++;
			j++;
		} else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
			out.push({ kind: "remove", text: a[i]! });
			i++;
		} else {
			out.push({ kind: "add", text: b[j]! });
			j++;
		}
	}
	while (i < m) out.push({ kind: "remove", text: a[i++]! });
	while (j < n) out.push({ kind: "add", text: b[j++]! });
	return out;
}

/**
 * ChatGPT-style side-by-side Canvas workspace with Edit, Preview, and line Diff views.
 */
export function CanvasPanel({ activeConversationId }: CanvasPanelProps) {
	const canvas = useUiStore((s) => s.canvas);
	const updateCanvas = useUiStore((s) => s.updateCanvas);
	const closeCanvas = useUiStore((s) => s.closeCanvas);
	const sendMessage = useChatStore((s) => s.sendMessage);
	const [copied, setCopied] = useState(false);

	const diffLines = useMemo(() => {
		if (canvas.viewMode !== "diff") return [];
		return computeSimpleLineDiff(canvas.initialContent ?? "", canvas.content);
	}, [canvas.viewMode, canvas.initialContent, canvas.content]);

	const hasChanges = canvas.content !== (canvas.initialContent ?? "");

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
				<div className="flex shrink-0 items-center gap-1">
					<div className="mr-1 inline-flex rounded-lg border border-border bg-muted/30 p-0.5">
						{(
							[
								{ id: "edit", label: "Edit", icon: Code2 },
								{ id: "preview", label: "Preview", icon: Eye },
								{ id: "diff", label: "Diff", icon: GitCompareArrows },
							] as const
						).map((tab) => {
							const Icon = tab.icon;
							const active = canvas.viewMode === tab.id;
							return (
								<button
									key={tab.id}
									type="button"
									onClick={() => updateCanvas({ viewMode: tab.id })}
									className={cn(
										"inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors",
										active
											? "bg-background text-foreground shadow-xs"
											: "text-muted-foreground hover:text-foreground",
									)}
								>
									<Icon className="size-3" />
									<span className="hidden sm:inline">{tab.label}</span>
									{tab.id === "diff" && hasChanges ? (
										<span className="size-1.5 rounded-full bg-emerald-500" />
									) : null}
								</button>
							);
						})}
					</div>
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
						onClick={() => void handleDownload()}
						aria-label="Download canvas"
						title="Export file"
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
				) : canvas.viewMode === "diff" ? (
					<div className="space-y-2">
						{!hasChanges ? (
							<p className="py-8 text-center text-xs text-muted-foreground">
								No edits yet since opening this snapshot.
							</p>
						) : (
							<>
								<div className="flex items-center justify-between text-[11px] text-muted-foreground">
									<span>
										+{diffLines.filter((l) => l.kind === "add").length} / −
										{diffLines.filter((l) => l.kind === "remove").length} lines vs opened snapshot
									</span>
									<button
										type="button"
										onClick={() => updateCanvas({ initialContent: canvas.content })}
										className="rounded-md border border-border px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-[var(--sidebar-hover)]"
									>
										Accept snapshot
									</button>
								</div>
								<pre className="overflow-x-hidden whitespace-pre-wrap break-words rounded-xl border border-border bg-muted/20 p-2 font-mono text-[12px] leading-5">
									{diffLines.map((line, i) => (
										<div
											key={i}
											className={cn(
												"rounded px-1.5",
												line.kind === "add" &&
													"bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
												line.kind === "remove" &&
													"bg-rose-500/15 text-rose-700 line-through dark:text-rose-300",
												line.kind === "same" && "text-muted-foreground",
											)}
										>
											{line.kind === "add" ? "+ " : line.kind === "remove" ? "− " : "  "}
											{line.text || " "}
										</div>
									))}
								</pre>
							</>
						)}
					</div>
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
