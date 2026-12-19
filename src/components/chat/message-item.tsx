"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
	AlertCircle,
	Bookmark,
	Check,
	CheckCircle2,
	ChevronDown,
	ChevronLeft,
	ChevronRight,
	Copy,
	ExternalLink,
	FileText,
	Globe,
	Loader2,
	MoreHorizontal,
	Pencil,
	RotateCcw,
	Sparkles,
	Volume2,
	VolumeX,
	Wrench,
} from "lucide-react";

import {
	Message,
	MessageAction,
	MessageActions,
	MessageContent,
} from "@/components/ai-elements/message";
import {
	BranchIcon,
	CanvasIcon,
	ShareUpIcon,
} from "@/components/icons/chatgpt-icons";
import {
	BlockRenderer,
	blocksToPlainText,
} from "@/components/message-renderer/block-renderer";
import { AttachmentChip } from "@/components/ui/file-preview-modal";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTts } from "@/hooks/use-speech";
import { parseBlocksForMessage } from "@/lib/blocks";
import type { StreamStep } from "@/lib/providers/types";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import { useUiStore } from "@/stores/ui-store";
import type { Message as MessageType } from "@/types/index";

export interface StreamingMessageMeta {
	reasoning: string;
	steps: StreamStep[];
	startedAt: number;
	thinkingStartedAt?: number;
	thinkingEndedAt?: number;
}

export interface MessageItemProps {
	message: MessageType;
	/** True for the synthetic trailing streaming bubble (no actions). */
	isStreamingLast?: boolean;
	/** Live streaming thinking & progress steps (present while streaming). */
	streamingMeta?: StreamingMessageMeta;
	/** Optional edit-version navigation info (`< 1 / 2 >`). */
	branchInfo?: {
		index: number;
		total: number;
		onPrev: () => void;
		onNext: () => void;
	};
}

/** Extract all `<think>...</think>` reasoning/tool traces from assistant text. */
function splitThinking(raw: string): { thinking: string | null; body: string } {
	const thoughts: string[] = [];
	let rest = raw;
	while (true) {
		const openIdx = rest.indexOf("<think>");
		if (openIdx === -1) break;
		const closeIdx = rest.indexOf("</think>", openIdx + 7);
		if (closeIdx === -1) {
			const tail = rest.slice(openIdx + 7).trim();
			if (tail) thoughts.push(tail);
			rest = rest.slice(0, openIdx);
			break;
		}
		const inside = rest.slice(openIdx + 7, closeIdx).trim();
		if (inside) thoughts.push(inside);
		rest = rest.slice(0, openIdx) + rest.slice(closeIdx + 8);
	}
	return {
		thinking: thoughts.length > 0 ? thoughts.join("\n\n") : null,
		body: rest.trim(),
	};
}

export function MessageItem({
	message,
	isStreamingLast,
	streamingMeta,
	branchInfo,
}: MessageItemProps) {
	const editUserMessage = useChatStore((s) => s.editUserMessage);
	const regenerate = useChatStore((s) => s.regenerate);
	const branchConversation = useChatStore((s) => s.branchConversation);
	const queuedIds = useChatStore((s) => s.queuedIds);

	const bookmarked = useUiStore((s) => s.bookmarkedIds.includes(message.id));
	const toggleBookmark = useUiStore((s) => s.toggleBookmark);
	const openCanvas = useUiStore((s) => s.openCanvas);
	const openFilePreview = useUiStore((s) => s.openFilePreview);
	const setQuotedText = useUiStore((s) => s.setQuotedText);
	const setShareConversationId = useUiStore((s) => s.setShareConversationId);
	const setActiveConversationId = useUiStore((s) => s.setActiveConversationId);

	const { speak, speakingMessageId } = useTts();
	const isSpeaking = speakingMessageId === message.id;

	const safeBlocks = parseBlocksForMessage(message.blocks);
	const [copied, setCopied] = useState(false);
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState("");
	const [thoughtExpanded, setThoughtExpanded] = useState<boolean | null>(null);
	const [nowTick, setNowTick] = useState(() => Date.now());
	const [selectedQuote, setSelectedQuote] = useState<string | null>(null);
	const copiedTimer = useRef<number | undefined>(undefined);
	const thoughtScrollRef = useRef<HTMLDivElement | null>(null);
	const thoughtStickRef = useRef(true);
	const thoughtLastTopRef = useRef(0);

	const isUser = message.role === "user";
	const isQueued = isUser && queuedIds.includes(message.id);

	const { thinkingText, displayBlocks } = useMemo(() => {
		if (isUser || safeBlocks.length !== 1 || safeBlocks[0]?.type !== "text") {
			return { thinkingText: null, displayBlocks: safeBlocks };
		}
		const { thinking, body } = splitThinking(safeBlocks[0].text);
		if (!thinking) return { thinkingText: null, displayBlocks: safeBlocks };
		return {
			thinkingText: thinking,
			displayBlocks: body ? [{ type: "text" as const, text: body }] : [],
		};
	}, [isUser, safeBlocks]);

	const liveThinking =
		streamingMeta?.reasoning && streamingMeta.reasoning.trim().length > 0
			? streamingMeta.reasoning.trim()
			: thinkingText;
	const hasBodyOutput = displayBlocks.some((b) =>
		b.type === "text" ? b.text.trim().length > 0 : true,
	);
	const isWorking = Boolean(
		isStreamingLast &&
			!hasBodyOutput &&
			(liveThinking ||
				(streamingMeta?.steps.length ?? 0) > 0 ||
				isStreamingLast),
	);
	const isActivelyThinking = Boolean(
		isStreamingLast && !hasBodyOutput,
	);
	// Stay compact: auto-collapse unified drawer as soon as answer output starts unless user explicitly opens it
	const isThoughtOpen =
		thoughtExpanded !== null ? thoughtExpanded : false;

	useEffect(() => {
		if (!isStreamingLast || hasBodyOutput) return;
		const id = window.setInterval(() => setNowTick(Date.now()), 120);
		return () => window.clearInterval(id);
	}, [isStreamingLast, hasBodyOutput]);

	useEffect(() => {
		const el = thoughtScrollRef.current;
		if (isStreamingLast && isThoughtOpen && el && thoughtStickRef.current) {
			el.scrollTop = el.scrollHeight;
			thoughtLastTopRef.current = el.scrollTop;
		}
	}, [liveThinking, isStreamingLast, isThoughtOpen]);

	useEffect(() => {
		return () => {
			if (copiedTimer.current !== undefined) {
				window.clearTimeout(copiedTimer.current);
			}
		};
	}, []);

	const handleCopy = async () => {
		try {
			await navigator.clipboard.writeText(blocksToPlainText(safeBlocks));
		} catch {
			return;
		}
		setCopied(true);
		if (copiedTimer.current !== undefined) {
			window.clearTimeout(copiedTimer.current);
		}
		copiedTimer.current = window.setTimeout(() => setCopied(false), 1500);
	};

	const startEdit = () => {
		setDraft(blocksToPlainText(safeBlocks));
		setEditing(true);
	};

	const handleSave = () => {
		if (!draft.trim()) return;
		setEditing(false);
		void editUserMessage(message.id, draft);
	};

	const copyButton = (
		<MessageAction
			onClick={handleCopy}
			aria-label="Copy message"
			title="Copy"
		>
			{copied ? (
				<Check className="size-4" aria-hidden="true" />
			) : (
				<Copy className="size-4" aria-hidden="true" />
			)}
		</MessageAction>
	);

	if (isUser) {
		return (
			<Message
				from="user"
				data-testid="message-item"
				data-role="user"
				className="flex-col items-end"
			>
				{editing ? (
					<div className="ml-auto w-full max-w-[85%] min-w-0 sm:max-w-[75%]">
						<textarea
							autoFocus
							value={draft}
							onChange={(e) => setDraft(e.target.value)}
							rows={3}
							aria-label="Edit message"
							className="w-full resize-y rounded-3xl border border-border bg-[var(--surface-bubble)] px-4 py-3 text-[15px] leading-6 text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
						/>
						<div className="mt-2 flex items-center justify-end gap-2">
							<Button
								type="button"
								variant="ghost"
								size="sm"
								onClick={() => setEditing(false)}
							>
								Cancel
							</Button>
							<Button
								type="button"
								size="sm"
								disabled={!draft.trim()}
								onClick={handleSave}
							>
								Save
							</Button>
						</div>
					</div>
				) : (
					<>
						{message.attachments && message.attachments.length > 0 ? (
							<div className="mb-1.5 ml-auto flex max-w-[85%] flex-wrap justify-end gap-2 sm:max-w-[75%]">
								{message.attachments.map((att) => (
									<AttachmentChip
										key={att.fileId}
										name={att.name}
										mimeType={att.mimeType}
										sizeBytes={att.sizeBytes}
										kind={att.kind}
										previewUrl={att.previewUrl}
										onClick={() =>
											openFilePreview({
												fileId: att.fileId,
												name: att.name,
												mimeType: att.mimeType,
												sizeBytes: att.sizeBytes,
												kind: att.kind,
												text: att.previewText,
												imageUrl: att.previewUrl,
												localPath: att.localPath,
											})
										}
									/>
								))}
							</div>
						) : null}
						<MessageContent className="ml-auto max-w-[78%] rounded-[22px] bg-[var(--surface-bubble)] px-4 py-2.5 text-foreground sm:max-w-[70%] sm:px-5">
							<BlockRenderer blocks={safeBlocks} conversationId={message.conversationId} />
						</MessageContent>
						{isQueued ? (
							<span
								data-testid="queued-chip"
								aria-label="Queued"
								className="mt-1 inline-flex items-center rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground"
							>
								Queued
							</span>
						) : null}
						<MessageActions
							className={cn(
								"mt-1 justify-end transition-opacity",
								"opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
								"[@media(hover:none)]:opacity-100",
							)}
						>
							{branchInfo && branchInfo.total > 1 ? (
								<div className="mr-1 inline-flex items-center gap-0.5 text-xs text-muted-foreground">
									<button
										type="button"
										aria-label="Previous version"
										disabled={branchInfo.index === 0}
										onClick={branchInfo.onPrev}
										className="rounded p-1 hover:bg-muted disabled:opacity-30"
									>
										<ChevronLeft className="size-3.5" />
									</button>
									<span className="tabular-nums">
										{branchInfo.index + 1} / {branchInfo.total}
									</span>
									<button
										type="button"
										aria-label="Next version"
										disabled={branchInfo.index === branchInfo.total - 1}
										onClick={branchInfo.onNext}
										className="rounded p-1 hover:bg-muted disabled:opacity-30"
									>
										<ChevronRight className="size-3.5" />
									</button>
								</div>
							) : null}
							{copyButton}
							<MessageAction
								onClick={startEdit}
								aria-label="Edit message"
								title="Edit"
							>
								<Pencil aria-hidden="true" />
							</MessageAction>
						</MessageActions>
					</>
				)}
			</Message>
		);
	}

	const plainText = blocksToPlainText(displayBlocks);
	const steps = streamingMeta?.steps ?? [];
	const allStepSources = useMemo(() => {
		const seen = new Set<string>();
		const list: Array<{ title: string; url: string }> = [];
		for (const step of steps) {
			for (const src of step.sources ?? []) {
				if (src?.url && !seen.has(src.url)) {
					seen.add(src.url);
					list.push(src);
				}
			}
		}
		return list;
	}, [steps]);
	const activeRunningStep = useMemo(
		() => [...steps].reverse().find((s) => s.status === "running"),
		[steps],
	);
	const latestFinishedStep = useMemo(
		() => (steps.length > 0 ? steps[steps.length - 1] : undefined),
		[steps],
	);
	const thoughtStart =
		streamingMeta?.thinkingStartedAt ?? streamingMeta?.startedAt;
	const thoughtEnd = streamingMeta?.thinkingEndedAt ?? nowTick;
	const thoughtSeconds =
		thoughtStart !== undefined
			? Math.max(0.1, (thoughtEnd - thoughtStart) / 1000).toFixed(1)
			: null;
	const hasUnifiedActivity = Boolean(
		steps.length > 0 || liveThinking || isActivelyThinking,
	);

	// Build a single ultra-compact ChatGPT/Claude-style summary label
	const activityHeadline = (() => {
		if (isWorking) {
			if (activeRunningStep) {
				return thoughtSeconds
					? `${activeRunningStep.label} · ${thoughtSeconds}s`
					: activeRunningStep.label;
			}
			return thoughtSeconds ? `Thinking… ${thoughtSeconds}s` : "Thinking…";
		}
		const parts: string[] = [];
		if (liveThinking || isActivelyThinking) {
			parts.push(thoughtSeconds ? `Thought for ${thoughtSeconds}s` : "Thought");
		} else if (latestFinishedStep) {
			parts.push(latestFinishedStep.label);
		}
		if (steps.length > 0) {
			parts.push(`${steps.length} ${steps.length === 1 ? "step" : "steps"}`);
		}
		if (allStepSources.length > 0) {
			parts.push(
				`${allStepSources.length} ${allStepSources.length === 1 ? "source" : "sources"}`,
			);
		}
		return parts.join(" · ") || "Activity";
	})();

	// Extract a brief 1-2 line snippet for the compact breathing window while actively working
	const breathingPreviewText = (() => {
		if (liveThinking) {
			const clean = liveThinking.replace(/\s+/g, " ").trim();
			return clean.length > 180 ? `…${clean.slice(-175)}` : clean;
		}
		if (activeRunningStep) return activeRunningStep.label;
		if (latestFinishedStep) return latestFinishedStep.label;
		return "Reasoning and preparing structured response…";
	})();

	return (
		<Message
			from="assistant"
			data-testid="message-item"
			data-role="assistant"
			className="flex-col items-start"
		>
			{hasUnifiedActivity ? (
				<div className="mb-2.5 w-full max-w-3xl">
					<button
						type="button"
						onClick={() => setThoughtExpanded(!isThoughtOpen)}
						className={cn(
							"inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
							isWorking
								? "border-blue-500/30 bg-blue-500/[0.08] text-foreground/90 hover:bg-blue-500/[0.14]"
								: "border-border/70 bg-muted/25 text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground",
						)}
					>
						{isWorking ? (
							<span className="relative flex size-2 shrink-0">
								<span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-75" />
								<span className="relative inline-flex size-2 rounded-full bg-blue-400" />
							</span>
						) : (
							<Sparkles className="size-3.5 shrink-0 text-muted-foreground" />
						)}
						<span className="truncate">{activityHeadline}</span>
						{steps.length > 0 || liveThinking ? (
							<ChevronDown
								className={cn(
									"size-3.5 shrink-0 opacity-75 transition-transform",
									isThoughtOpen && "rotate-180",
								)}
							/>
						) : null}
					</button>

					{/* Compact breathing preview window ONLY while working before answer output starts */}
					{isWorking && !isThoughtOpen ? (
						<div
							onClick={() => setThoughtExpanded(true)}
							title="Click to inspect steps and reasoning"
							className="mt-1.5 flex cursor-pointer items-start gap-2.5 pl-1.5"
						>
							<span className="mt-1 w-[2px] self-stretch rounded-full bg-gradient-to-b from-blue-400/80 via-blue-400/30 to-transparent animate-pulse" />
							<p className="line-clamp-2 text-[12px] leading-relaxed text-muted-foreground/85">
								{breathingPreviewText}
							</p>
						</div>
					) : null}

					{/* Single unified Activity + Reasoning drawer when expanded */}
					{isThoughtOpen && (steps.length > 0 || liveThinking) ? (
						<div className="mt-2 flex items-stretch gap-2.5">
							<button
								type="button"
								aria-label="Collapse activity"
								title="Click line to collapse"
								onClick={() => setThoughtExpanded(false)}
								className="group/rail flex w-3 shrink-0 cursor-pointer justify-center py-0.5"
							>
								<span className="h-full w-[2px] rounded-full bg-border transition-colors group-hover/rail:w-[3px] group-hover/rail:bg-blue-400" />
							</button>
							<div
								ref={thoughtScrollRef}
								onWheel={(e) => {
									if (e.deltaY < 0) thoughtStickRef.current = false;
								}}
								onScroll={(e) => {
									const el = e.currentTarget;
									const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
									if (el.scrollTop < thoughtLastTopRef.current - 2) {
										thoughtStickRef.current = false;
									} else if (dist <= 20) {
										thoughtStickRef.current = true;
									}
									thoughtLastTopRef.current = el.scrollTop;
								}}
								onClick={() => setThoughtExpanded(false)}
								title="Click to collapse"
								className="max-h-56 min-w-0 flex-1 cursor-pointer space-y-2.5 overflow-y-auto rounded-xl border border-border/60 bg-muted/20 px-3.5 py-2.5 text-[12px] text-muted-foreground transition-colors hover:border-border"
							>
								{steps.length > 0 ? (
									<div className="space-y-1.5">
										{steps.map((step) => {
											const StepIcon =
												step.kind === "search"
													? Globe
													: step.kind === "fetch"
														? FileText
														: step.kind === "thinking"
															? Sparkles
															: Wrench;
											return (
												<div key={step.id} className="space-y-1">
													<div className="flex items-center gap-2 text-xs">
														{step.status === "running" ? (
															<Loader2 className="size-3.5 shrink-0 animate-spin text-blue-400" />
														) : step.status === "error" ? (
															<AlertCircle className="size-3.5 shrink-0 text-amber-400" />
														) : (
															<CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" />
														)}
														<StepIcon className="size-3.5 shrink-0 text-muted-foreground" />
														<span className="min-w-0 flex-1 truncate font-medium text-foreground/90">
															{step.label}
														</span>
														{typeof step.durationMs === "number" ? (
															<span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">
																{(step.durationMs / 1000).toFixed(1)}s
															</span>
														) : null}
													</div>
													{step.sources && step.sources.length > 0 ? (
														<div
															className="flex flex-wrap gap-1.5 pl-6"
															onClick={(e) => e.stopPropagation()}
														>
															{step.sources.slice(0, 6).map((src, idx) => {
																let host = src.url;
																try {
																	host = new URL(src.url).hostname.replace(
																		/^www\./,
																		"",
																	);
																} catch {
																	// keep url
																}
																return (
																	<a
																		key={`${src.url}-${idx}`}
																		href={src.url}
																		target="_blank"
																		rel="noopener noreferrer"
																		title={src.title}
																		className="inline-flex max-w-[200px] items-center gap-1 rounded-full border border-border bg-background/80 px-2.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
																	>
																		<span className="truncate">{host}</span>
																		<ExternalLink className="size-2.5 shrink-0 opacity-60" />
																	</a>
																);
															})}
														</div>
													) : null}
												</div>
											);
										})}
									</div>
								) : null}
								{liveThinking ? (
									<div
										className={cn(
											"whitespace-pre-wrap leading-relaxed",
											steps.length > 0 && "border-t border-border/50 pt-2",
										)}
									>
										{liveThinking}
									</div>
								) : null}
							</div>
						</div>
					) : null}
				</div>
			) : null}

			<div
				className="w-full max-w-3xl"
				onMouseUp={() => {
					if (isStreamingLast) return;
					const sel = window.getSelection()?.toString().trim();
					setSelectedQuote(sel && sel.length >= 3 ? sel.slice(0, 400) : null);
				}}
			>
				<MessageContent className="w-full max-w-3xl">
					{displayBlocks.length > 0 ? (
						<BlockRenderer
							blocks={displayBlocks}
							conversationId={message.conversationId}
							isStreaming={isStreamingLast}
						/>
					) : null}
				</MessageContent>
				{selectedQuote ? (
					<div className="mt-1.5 flex items-center gap-2">
						<button
							type="button"
							onClick={() => {
								setQuotedText(selectedQuote);
								setSelectedQuote(null);
								window.getSelection()?.removeAllRanges();
							}}
							className="inline-flex items-center gap-1.5 rounded-full border border-border bg-[var(--surface-popover)] px-3 py-1 text-xs font-medium text-foreground shadow-sm transition-colors hover:bg-[var(--sidebar-hover)]"
						>
							<span>“Ask about selected text”</span>
						</button>
					</div>
				) : null}
			</div>

			{isStreamingLast ? null : (
				<MessageActions className="mt-2 gap-0.5 text-muted-foreground">
					{branchInfo && branchInfo.total > 1 ? (
						<div className="mr-1 inline-flex items-center gap-0.5 text-xs text-muted-foreground">
							<button
								type="button"
								aria-label="Previous response version"
								disabled={branchInfo.index === 0}
								onClick={branchInfo.onPrev}
								className="rounded p-1 hover:bg-muted disabled:opacity-30"
							>
								<ChevronLeft className="size-3.5" />
							</button>
							<span className="tabular-nums">
								{branchInfo.index + 1} / {branchInfo.total}
							</span>
							<button
								type="button"
								aria-label="Next response version"
								disabled={branchInfo.index === branchInfo.total - 1}
								onClick={branchInfo.onNext}
								className="rounded p-1 hover:bg-muted disabled:opacity-30"
							>
								<ChevronRight className="size-3.5" />
							</button>
						</div>
					) : null}
					{copyButton}
					<MessageAction
						onClick={() => speak(message.id, plainText)}
						aria-label={isSpeaking ? "Stop reading" : "Read aloud"}
						title={isSpeaking ? "Stop" : "Read aloud"}
						className={cn(isSpeaking && "text-blue-400")}
					>
						{isSpeaking ? (
							<VolumeX aria-hidden="true" />
						) : (
							<Volume2 aria-hidden="true" />
						)}
					</MessageAction>
					<MessageAction
						onClick={() => setShareConversationId(message.conversationId)}
						aria-label="Share response"
						title="Share"
					>
						<ShareUpIcon aria-hidden="true" />
					</MessageAction>
					<MessageAction
						onClick={() => void regenerate(message.id)}
						aria-label="Regenerate response"
						title="Regenerate"
					>
						<RotateCcw aria-hidden="true" />
					</MessageAction>
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<MessageAction aria-label="More message actions" title="More">
								<MoreHorizontal aria-hidden="true" />
							</MessageAction>
						</DropdownMenuTrigger>
						<DropdownMenuContent
							align="start"
							className="min-w-48 rounded-xl border-[var(--popover-border)] bg-[var(--surface-popover)] p-1.5 shadow-xl"
						>
							<DropdownMenuItem
								className="rounded-lg px-2.5 py-2 text-[13px]"
								onSelect={async () => {
									const branched = await branchConversation(
										message.conversationId,
										message.id,
									);
									if (branched) setActiveConversationId(branched.id);
								}}
							>
								<BranchIcon className="mr-2 size-4" />
								Branch in new chat
							</DropdownMenuItem>
							<DropdownMenuItem
								className="rounded-lg px-2.5 py-2 text-[13px]"
								onSelect={() =>
									openCanvas({
										title: "Canvas",
										language: "markdown",
										content: plainText,
										viewMode: "edit",
									})
								}
							>
								<CanvasIcon className="mr-2 size-4" />
								Open in Canvas
							</DropdownMenuItem>
							<DropdownMenuItem
								className="rounded-lg px-2.5 py-2 text-[13px]"
								onSelect={() => toggleBookmark(message.id)}
							>
								<Bookmark className="mr-2 size-4" />
								{bookmarked ? "Remove from Library" : "Save to Library"}
							</DropdownMenuItem>
							{message.modelUsed ? (
								<>
									<DropdownMenuSeparator className="my-1" />
									<div className="px-2.5 py-1.5 text-[11px] text-muted-foreground">
										Model: {message.modelUsed.modelId}
										{message.usage?.totalTokens
											? ` · ${message.usage.totalTokens} tokens`
											: ""}
									</div>
								</>
							) : null}
						</DropdownMenuContent>
					</DropdownMenu>
				</MessageActions>
			)}
		</Message>
	);
}
