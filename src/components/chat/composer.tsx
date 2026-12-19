"use client";

import {
	useEffect,
	useRef,
	useState,
	type DragEvent,
	type FormEvent,
	type KeyboardEvent,
} from "react";
import {
	Compass,
	Globe,
	GraduationCap,
	Loader2,
	Mic,
	MicOff,
	Paperclip,
	Plus,
	X,
} from "lucide-react";

import { AttachmentChip } from "@/components/ui/file-preview-modal";

import {
	PromptInput,
	PromptInputSubmit,
	PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import { CanvasIcon, ThinkIcon } from "@/components/icons/chatgpt-icons";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useDictation } from "@/hooks/use-speech";
import { getDesktopApi } from "@/lib/desktop";
import { matchSlashCommands, type SlashCommandDef } from "@/lib/slash-commands";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import {
	useUiStore,
	type ComposerAttachment,
	type ComposerMode,
} from "@/stores/ui-store";
import type { AttachmentRef } from "@/types/index";

export interface ComposerProps {
	conversationId?: string;
	/** Optional override submit handler (used by Home "/" and Project workspace). */
	onCustomSubmit?: (payload: {
		text: string;
		mode: ComposerMode;
		attachments: ComposerAttachment[];
		attachmentRefs?: AttachmentRef[];
		modelPromptPrefix?: string;
	}) => Promise<void> | void;
	/** Hide the disclaimer line below composer when embedded in compact cards. */
	hideDisclaimer?: boolean;
	initialText?: string;
}

const MODE_META: Record<
	Exclude<ComposerMode, "default">,
	{ label: string; instruction: string }
> = {
	think: {
		label: "Think",
		instruction:
			"[Mode: Deep Reasoning] Think step-by-step carefully before concluding. Put brief reasoning inside <think>...</think> if helpful, then give a clear answer.",
	},
	search: {
		label: "Search",
		instruction:
			"[Mode: Web Search] Provide current, source-grounded answers and clearly cite references.",
	},
	"deep-research": {
		label: "Deep research",
		instruction:
			"[Mode: Deep Research] Conduct a comprehensive, multi-angle analysis structured with executive summary, key findings, comparisons, and cited takeaways.",
	},
	"create-image": {
		label: "Create image",
		instruction:
			"[Mode: Visual / Image] Produce a clean, detailed inline SVG illustration wrapped in a ```svg code block along with a brief caption.",
	},
	canvas: {
		label: "Canvas",
		instruction:
			"[Mode: Canvas Document] Produce a clean, well-structured artifact suitable for side-by-side editing in Canvas.",
	},
	study: {
		label: "Study and learn",
		instruction:
			"[Mode: Study & Learn] Teach clearly step-by-step, check understanding, and include practice questions or examples.",
	},
};

function isTextLikeFile(file: File): boolean {
	if (file.type.startsWith("text/")) return true;
	return /\.(txt|md|markdown|csv|tsv|json|js|jsx|ts|tsx|py|rs|go|java|c|cpp|h|css|html|xml|yaml|yml|toml|sql|sh|ps1)$/i.test(
		file.name,
	);
}

async function readComposerFile(file: File): Promise<ComposerAttachment> {
	const id = globalThis.crypto.randomUUID();
	if (file.type.startsWith("image/")) {
		const previewUrl = await new Promise<string | undefined>((resolve) => {
			const reader = new FileReader();
			reader.onload = () =>
				resolve(typeof reader.result === "string" ? reader.result : undefined);
			reader.onerror = () => resolve(undefined);
			reader.readAsDataURL(file);
		});
		return {
			id,
			name: file.name,
			mimeType: file.type,
			sizeBytes: file.size,
			kind: "image",
			previewUrl,
		};
	}

	let textContent: string | undefined;
	let localPath: string | undefined;
	if (isTextLikeFile(file) && file.size <= 512_000) {
		try {
			textContent = (await file.text()).slice(0, 60_000);
		} catch {
			textContent = undefined;
		}
	} else {
		try {
			const dataUrl = await new Promise<string>((resolve, reject) => {
				const reader = new FileReader();
				reader.onload = () =>
					resolve(typeof reader.result === "string" ? reader.result : "");
				reader.onerror = () => reject(reader.error ?? new Error("read failed"));
				reader.readAsDataURL(file);
			});
			const commaIdx = dataUrl.indexOf(",");
			const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : "";
			if (base64) {
				const parsed = await getDesktopApi().parseFile({
					name: file.name,
					mimeType: file.type || "application/octet-stream",
					base64,
				});
				localPath = parsed.localPath;
				if (parsed.text.trim()) textContent = parsed.text.slice(0, 60_000);
			}
		} catch {
			// Fallback to metadata note
		}
	}

	return {
		id,
		name: file.name,
		mimeType: file.type || "application/octet-stream",
		sizeBytes: file.size,
		kind: isTextLikeFile(file) ? "text" : "document",
		textContent,
		localPath,
	};
}

export function Composer({
	conversationId,
	onCustomSubmit,
	hideDisclaimer = false,
	initialText = "",
}: ComposerProps) {
	const sendMessage = useChatStore((s) => s.sendMessage);
	const stopStreaming = useChatStore((s) => s.stopStreaming);
	const streaming = useChatStore((s) => s.streaming);
	const streamError = useChatStore((s) => s.streamError);
	const queuedIds = useChatStore((s) => s.queuedIds);
	const conversationMessages = useChatStore((s) =>
		conversationId ? s.messagesById[conversationId] : undefined,
	);
	const enterToSend = useSettingsStore((s) => s.settings?.enterToSend ?? true);

	const composerMode = useUiStore((s) => s.composerMode);
	const setComposerMode = useUiStore((s) => s.setComposerMode);
	const openCanvas = useUiStore((s) => s.openCanvas);
	const openSettings = useUiStore((s) => s.openSettings);
	const openFilePreview = useUiStore((s) => s.openFilePreview);
	const setActiveView = useUiStore((s) => s.setActiveView);
	const setActiveConversationId = useUiStore((s) => s.setActiveConversationId);
	const quotedText = useUiStore((s) => s.quotedText);
	const setQuotedText = useUiStore((s) => s.setQuotedText);
	const setVoiceOpen = useUiStore((s) => s.setVoiceOpen);

	const hasQueuedUserMessage = (conversationMessages ?? []).some(
		(m) => m.role === "user" && queuedIds.includes(m.id),
	);

	const [text, setText] = useState(initialText);
	const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
	const [dragOver, setDragOver] = useState(false);
	const [dismissedKey, setDismissedKey] = useState<string | null>(null);
	const [slashDismissed, setSlashDismissed] = useState(false);
	const [slashActiveIdx, setSlashActiveIdx] = useState(0);
	const fileInputRef = useRef<HTMLInputElement>(null);

	const slashMatches = slashDismissed ? [] : matchSlashCommands(text);
	const showSlashMenu = slashMatches.length > 0;
	const clampedSlashIdx =
		slashMatches.length > 0 ? slashActiveIdx % slashMatches.length : 0;

	const runSlashCommand = (cmd: SlashCommandDef) => {
		setSlashDismissed(false);
		setSlashActiveIdx(0);
		if (cmd.action.type === "mode") {
			setComposerMode(
				composerMode === cmd.action.mode ? "default" : cmd.action.mode,
			);
			setText("");
		} else if (cmd.action.type === "insert") {
			setText(cmd.action.template);
		} else if (cmd.action.type === "view") {
			setText("");
			if (cmd.action.view === "canvas") {
				setComposerMode("canvas");
				openCanvas();
			} else if (cmd.action.view === "settings") {
				openSettings("general");
			} else {
				setActiveView(cmd.action.view);
			}
		} else if (cmd.action.type === "new-chat") {
			setText("");
			setActiveView("chat");
			setActiveConversationId(null);
		} else if (cmd.action.type === "clear") {
			setText("");
			setComposerMode("default");
			setQuotedText(null);
		}
	};

	useEffect(() => {
		if (initialText) setText(initialText);
	}, [initialText]);

	const {
		supported: micSupported,
		listening,
		transcribing,
		error: dictationError,
		clearError: clearDictationError,
		toggle: toggleMic,
	} = useDictation((chunk) => {
		setText((prev) => (prev ? `${prev} ${chunk}` : chunk));
	});

	const isStreaming = Boolean(
		conversationId && streaming?.conversationId === conversationId,
	);
	const errorKey =
		conversationId && streamError?.conversationId === conversationId
			? `${conversationId}:${streamError.code}:${streamError.message ?? ""}`
			: null;
	const showError = errorKey !== null && dismissedKey !== errorKey;

	const prevStreamErrorRef = useRef(streamError);
	useEffect(() => {
		const prev = prevStreamErrorRef.current;
		prevStreamErrorRef.current = streamError;
		if (prev !== null && streamError === null) {
			setDismissedKey(null);
		}
	}, [streamError]);

	const detail = streamError?.message?.trim();
	const errorMessage =
		streamError?.code === "rate_limited"
			? detail || "Free model quota reached — wait a moment or switch model."
			: streamError?.code === "not_configured"
				? detail || "Selected provider is not configured — check OpenCode or Settings → Providers."
				: detail || "Something went wrong sending your message. Please try again.";

	const handleFiles = async (fileList: FileList | null) => {
		if (!fileList || fileList.length === 0) return;
		const parsed = await Promise.all(Array.from(fileList).map(readComposerFile));
		setAttachments((prev) => [...prev, ...parsed]);
	};

	const buildModelPrefix = (
		mode: ComposerMode,
		files: ComposerAttachment[],
	): string | undefined => {
		const parts: string[] = [];
		if (mode !== "default") {
			parts.push(MODE_META[mode].instruction);
		}
		for (const file of files) {
			if (file.textContent) {
				parts.push(
					`[Attached file: ${file.name}]\n\`\`\`\n${file.textContent}\n\`\`\``,
				);
			} else if (file.kind === "image") {
				parts.push(`[Attached image: ${file.name}]`);
			} else {
				parts.push(`[Attached file: ${file.name} (${file.sizeBytes} bytes)]`);
			}
		}
		return parts.length > 0 ? parts.join("\n\n") : undefined;
	};

	const handleSend = async () => {
		const trimmed = text.trim();
		if ((!trimmed && attachments.length === 0) || isStreaming) return;
		const quotePrefix = quotedText ? `> ${quotedText.replace(/\n+/g, "\n> ")}\n\n` : "";
		const effectiveText =
			(trimmed ? `${quotePrefix}${trimmed}` : `${quotePrefix}Please inspect the attached file(s): ${attachments.map((a) => a.name).join(", ")}`).trim();
		const activeMode = composerMode;
		const currentFiles = attachments;
		const modelPromptPrefix = buildModelPrefix(activeMode, currentFiles);
		const attachmentRefs: AttachmentRef[] = currentFiles.map((f) => ({
			fileId: f.id,
			name: f.name,
			mimeType: f.mimeType,
			sizeBytes: f.sizeBytes,
			kind: f.kind,
			...(f.textContent ? { previewText: f.textContent } : {}),
			...(f.localPath ? { localPath: f.localPath } : {}),
			...(f.previewUrl ? { previewUrl: f.previewUrl } : {}),
		}));

		setText("");
		setAttachments([]);
		setQuotedText(null);
		setDismissedKey(null);

		if (activeMode === "canvas") {
			openCanvas({ title: effectiveText.slice(0, 40) || "Canvas" });
		}

		if (onCustomSubmit) {
			await onCustomSubmit({
				text: effectiveText,
				mode: activeMode,
				attachments: currentFiles,
				attachmentRefs,
				modelPromptPrefix,
			});
			return;
		}
		if (!conversationId) return;

		void sendMessage(conversationId, effectiveText, {
			mode: activeMode,
			attachments: attachmentRefs,
			modelPromptPrefix,
		});
	};

	const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		void handleSend();
	};

	const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.nativeEvent.isComposing) return;
		if (showSlashMenu) {
			if (event.key === "ArrowDown") {
				event.preventDefault();
				setSlashActiveIdx((prev) => (prev + 1) % slashMatches.length);
				return;
			}
			if (event.key === "ArrowUp") {
				event.preventDefault();
				setSlashActiveIdx(
					(prev) => (prev - 1 + slashMatches.length) % slashMatches.length,
				);
				return;
			}
			if (event.key === "Escape") {
				event.preventDefault();
				setSlashDismissed(true);
				return;
			}
			if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey) {
				const selected = slashMatches[clampedSlashIdx];
				if (selected) {
					event.preventDefault();
					runSlashCommand(selected);
					return;
				}
			}
		}
		if (event.key !== "Enter") return;
		if (enterToSend) {
			if (!event.shiftKey) {
				event.preventDefault();
				void handleSend();
			}
		} else if (event.metaKey || event.ctrlKey) {
			event.preventDefault();
			void handleSend();
		}
	};

	const handleDrop = (e: DragEvent<HTMLDivElement>) => {
		e.preventDefault();
		setDragOver(false);
		void handleFiles(e.dataTransfer.files);
	};

	const canSend = Boolean(text.trim() || attachments.length > 0);

	return (
		<div
			className="px-3 pt-2 sm:px-4"
			style={{
				paddingBottom: hideDisclaimer
					? "0px"
					: "max(0.75rem, env(safe-area-inset-bottom))",
			}}
			onDragOver={(e) => {
				e.preventDefault();
				setDragOver(true);
			}}
			onDragLeave={() => setDragOver(false)}
			onDrop={handleDrop}
		>
			<input
				ref={fileInputRef}
				type="file"
				multiple
				className="sr-only"
				onChange={(e) => {
					void handleFiles(e.target.files);
					e.target.value = "";
				}}
			/>

			{dictationError ? (
				<div
					role="alert"
					className="mx-auto mb-2 flex w-full max-w-3xl items-center justify-between gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-400"
				>
					<p className="min-w-0 flex-1">{dictationError}</p>
					<button
						type="button"
						aria-label="Dismiss dictation error"
						onClick={clearDictationError}
						className="rounded p-1 hover:bg-red-500/20"
					>
						<X className="size-3.5" />
					</button>
				</div>
			) : null}

			{showError ? (
				<div
					role="alert"
					data-testid="stream-error-banner"
					className="mx-auto mb-2.5 flex w-full max-w-3xl items-center justify-between gap-3 rounded-2xl border border-border bg-muted px-4 py-3 text-sm text-foreground"
				>
					<p className="min-w-0 flex-1">{errorMessage}</p>
					<button
						type="button"
						onClick={() => openSettings("providers")}
						className="shrink-0 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
					>
						Providers / Keys
					</button>
					<button
						type="button"
						aria-label="Dismiss"
						title="Dismiss"
						onClick={() => setDismissedKey(errorKey)}
						className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
					>
						<X className="size-4" aria-hidden="true" />
					</button>
				</div>
			) : null}

			<PromptInput
				onSubmit={handleSubmit}
				className={cn(
					"mx-auto flex w-full max-w-3xl flex-col rounded-[28px] border border-[var(--composer-border)] bg-[var(--surface-composer)] px-3.5 py-2.5 shadow-lg transition-colors focus-within:border-foreground/30",
					dragOver && "border-blue-500 ring-2 ring-blue-500/30",
				)}
			>
				{quotedText ? (
					<div className="mb-2 flex items-start justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
						<p className="line-clamp-2 min-w-0 flex-1 italic">
							“{quotedText}”
						</p>
						<button
							type="button"
							aria-label="Clear quote"
							onClick={() => setQuotedText(null)}
							className="shrink-0 rounded p-0.5 hover:text-foreground"
						>
							<X className="size-3.5" />
						</button>
					</div>
				) : null}
				{/* Attachment previews — clickable to preview before sending */}
				{attachments.length > 0 ? (
					<div className="mb-2 flex flex-wrap gap-2">
						{attachments.map((file) => (
							<AttachmentChip
								key={file.id}
								name={file.name}
								mimeType={file.mimeType}
								sizeBytes={file.sizeBytes}
								kind={file.kind}
								previewUrl={file.previewUrl}
								onClick={() =>
									openFilePreview({
										fileId: file.id,
										name: file.name,
										mimeType: file.mimeType,
										sizeBytes: file.sizeBytes,
										kind: file.kind,
										text: file.textContent,
										imageUrl: file.previewUrl,
										localPath: file.localPath,
									})
								}
								onRemove={() =>
									setAttachments((prev) =>
										prev.filter((a) => a.id !== file.id),
									)
								}
							/>
						))}
					</div>
				) : null}

				{/* Floating slash commands palette */}
				{showSlashMenu ? (
					<div
						role="listbox"
						aria-label="Slash commands"
						className="mb-2 max-h-60 overflow-y-auto rounded-2xl border border-[var(--popover-border)] bg-[var(--surface-popover)] p-1.5 shadow-xl"
					>
						{slashMatches.map((cmd, idx) => {
							const active = idx === clampedSlashIdx;
							return (
								<button
									key={cmd.id}
									type="button"
									role="option"
									aria-selected={active}
									onMouseEnter={() => setSlashActiveIdx(idx)}
									onMouseDown={(e) => {
										e.preventDefault();
										runSlashCommand(cmd);
									}}
									className={cn(
										"flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-1.5 text-left transition-colors",
										active
											? "bg-[var(--sidebar-active)] text-foreground"
											: "text-foreground/90 hover:bg-[var(--sidebar-hover)]",
									)}
								>
									<div className="flex min-w-0 items-center gap-2">
										<code className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11.5px] font-semibold text-foreground">
											{cmd.command}
										</code>
										<span className="truncate text-[12.5px] text-muted-foreground">
											{cmd.description}
										</span>
									</div>
									<span className="shrink-0 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/75">
										{cmd.category}
									</span>
								</button>
							);
						})}
					</div>
				) : null}

				{/* Top row: auto-growing textarea */}
				<PromptInputTextarea
					value={text}
					onChange={(e) => {
						setText(e.target.value);
						setSlashDismissed(false);
						setSlashActiveIdx(0);
					}}
					onKeyDown={handleKeyDown}
					placeholder="Message OpenGPT (type / for commands)"
					aria-label="Message OpenGPT"
				/>

				{/* Bottom toolbar row matching ChatGPT screenshot */}
				<div className="mt-1 flex items-center justify-between gap-2">
					<div className="flex flex-wrap items-center gap-1.5">
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<button
									type="button"
									aria-label="Add photos and tools"
									title="Add photos, files, and tools"
									className="inline-flex size-8 items-center justify-center rounded-full text-foreground/80 transition-colors hover:bg-white/10 hover:text-foreground"
								>
									<Plus className="size-[18px]" />
								</button>
							</DropdownMenuTrigger>
							<DropdownMenuContent
								align="start"
								side="top"
								className="w-56 rounded-2xl border-[var(--popover-border)] bg-[var(--surface-popover)] p-1.5 shadow-2xl"
							>
								<DropdownMenuItem
									className="rounded-xl px-3 py-2 text-[13.5px]"
									onSelect={() => fileInputRef.current?.click()}
								>
									<Paperclip className="mr-2.5 size-4" />
									Add photos &amp; files
								</DropdownMenuItem>
								<DropdownMenuSeparator className="my-1" />
								<DropdownMenuItem
									className="rounded-xl px-3 py-2 text-[13.5px]"
									onSelect={() => setComposerMode("think")}
								>
									<ThinkIcon className="mr-2.5 size-4" />
									Think longer
								</DropdownMenuItem>
								<DropdownMenuItem
									className="rounded-xl px-3 py-2 text-[13.5px]"
									onSelect={() => setComposerMode("deep-research")}
								>
									<Compass className="mr-2.5 size-4" />
									Deep research
								</DropdownMenuItem>
								<DropdownMenuItem
									className="rounded-xl px-3 py-2 text-[13.5px]"
									onSelect={() => setComposerMode("search")}
								>
									<Globe className="mr-2.5 size-4" />
									Web search
								</DropdownMenuItem>
								<DropdownMenuItem
									className="rounded-xl px-3 py-2 text-[13.5px]"
									onSelect={() => {
										setComposerMode("canvas");
										openCanvas();
									}}
								>
									<CanvasIcon className="mr-2.5 size-4" />
									Canvas
								</DropdownMenuItem>
								<DropdownMenuItem
									className="rounded-xl px-3 py-2 text-[13.5px]"
									onSelect={() => setComposerMode("study")}
								>
									<GraduationCap className="mr-2.5 size-4" />
									Study and learn
								</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>

						{/* Direct Think pill matching screenshot */}
						<button
							type="button"
							aria-pressed={composerMode === "think"}
							onClick={() =>
								setComposerMode(composerMode === "think" ? "default" : "think")
							}
							className={cn(
								"inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors",
								composerMode === "think"
									? "border-blue-500/60 bg-blue-500/15 text-blue-400"
									: "border-transparent text-muted-foreground hover:bg-white/10 hover:text-foreground",
							)}
						>
							<ThinkIcon className="size-4" />
							<span>Think</span>
						</button>

						{/* Active non-think mode removable chip */}
						{composerMode !== "default" && composerMode !== "think" ? (
							<span className="inline-flex h-7 items-center gap-1 rounded-full bg-blue-500/15 px-2.5 text-xs font-medium text-blue-400">
								<span>{MODE_META[composerMode].label}</span>
								<button
									type="button"
									aria-label={`Disable ${MODE_META[composerMode].label}`}
									onClick={() => setComposerMode("default")}
									className="rounded-full p-0.5 hover:bg-blue-500/20"
								>
									<X className="size-3" />
								</button>
							</span>
						) : null}
					</div>

					<div className="flex items-center gap-1.5">
						<button
							type="button"
							disabled={!micSupported || transcribing}
							onClick={toggleMic}
							aria-label={
								transcribing
									? "Transcribing audio"
									: listening
										? "Stop recording and transcribe"
										: "Dictate with Whisper"
							}
							title={
								!micSupported
									? "Voice dictation not supported"
									: transcribing
										? "Transcribing with Whisper…"
										: listening
											? "Stop recording and transcribe"
											: "Record & transcribe (Whisper)"
							}
							className={cn(
								"inline-flex size-8 items-center justify-center rounded-full transition-colors disabled:opacity-50",
								listening
									? "bg-red-500/20 text-red-400 animate-pulse"
									: transcribing
										? "bg-blue-500/20 text-blue-400"
										: "text-foreground/75 hover:bg-white/10 hover:text-foreground",
							)}
						>
							{transcribing ? (
								<Loader2 className="size-[17px] animate-spin" />
							) : listening ? (
								<MicOff className="size-[17px]" />
							) : (
								<Mic className="size-[17px]" />
							)}
						</button>

						{isStreaming ? (
							<PromptInputSubmit status="streaming" onStop={stopStreaming} />
						) : (
							<PromptInputSubmit
								disabled={!canSend}
								voiceFallback
								onVoiceClick={() => setVoiceOpen(true)}
							/>
						)}
					</div>
				</div>
			</PromptInput>

			{hasQueuedUserMessage ? (
				<p
					role="status"
					className="mx-auto mt-2 w-full max-w-3xl text-center text-xs text-muted-foreground"
				>
					Queued — will send when online
				</p>
			) : null}

			{!hideDisclaimer ? (
				<p className="mx-auto mt-2 w-full max-w-3xl text-center text-[11px] text-muted-foreground">
					OpenGPT can make mistakes. Check important info.
				</p>
			) : null}
		</div>
	);
}
