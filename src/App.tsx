import { useEffect, useMemo, useRef, useState } from "react";
import {
	Bookmark,
	Check,
	Code2,
	Download,
	FileText,
	Folder,
	GraduationCap,
	Lightbulb,
	PenLine,
	Plus,
	Sparkles,
	Trash2,
	Upload,
} from "lucide-react";

import { Response } from "@/components/ai-elements/response";
import { BrainView } from "@/components/brain/brain-view";
import { Composer } from "@/components/chat/composer";
import { MessageList } from "@/components/chat/message-list";
import { ModelSelector } from "@/components/chat/model-selector";
import {
	CanvasIcon,
	ChatGPTLogo,
	TemporaryChatIcon,
} from "@/components/icons/chatgpt-icons";
import { blocksToPlainText } from "@/components/message-renderer/block-renderer";
import { AppShell } from "@/components/sidebar/app-shell";
import { AttachmentChip } from "@/components/ui/file-preview-modal";
import { getDesktopApi } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useUiStore, type ComposerMode } from "@/stores/ui-store";
import type { AttachmentRef } from "@/types/index";

const SUGGESTION_CHIPS: {
	label: string;
	prompt: string;
	mode: ComposerMode;
	icon: typeof Sparkles;
	colorClass: string;
}[] = [
	{
		label: "Interactive UI",
		prompt: "Create an interactive dashboard or questionnaire using UI for ",
		mode: "default",
		icon: Sparkles,
		colorClass: "text-emerald-500 dark:text-emerald-400",
	},
	{
		label: "Summarize text",
		prompt: "Summarize the key points from:\n\n",
		mode: "default",
		icon: FileText,
		colorClass: "text-amber-400",
	},
	{
		label: "Code",
		prompt: "Write clean TypeScript code to ",
		mode: "canvas",
		icon: Code2,
		colorClass: "text-sky-400",
	},
	{
		label: "Help me write",
		prompt: "Help me draft a clear, concise ",
		mode: "default",
		icon: PenLine,
		colorClass: "text-violet-400",
	},
	{
		label: "Study & learn",
		prompt: "Teach me step-by-step about ",
		mode: "study",
		icon: GraduationCap,
		colorClass: "text-blue-400",
	},
	{
		label: "Brainstorm",
		prompt: "Give me 5 creative ideas for ",
		mode: "default",
		icon: Lightbulb,
		colorClass: "text-yellow-400",
	},
];

function LibraryView() {
	const messagesById = useChatStore((s) => s.messagesById);
	const bookmarkedIds = useUiStore((s) => s.bookmarkedIds);
	const toggleBookmark = useUiStore((s) => s.toggleBookmark);
	const setActiveConversationId = useUiStore((s) => s.setActiveConversationId);
	const openCanvas = useUiStore((s) => s.openCanvas);

	const savedMessages = useMemo(() => {
		const list: Array<{ convId: string; id: string; text: string }> = [];
		for (const [convId, msgs] of Object.entries(messagesById)) {
			for (const msg of msgs) {
				if (bookmarkedIds.includes(msg.id)) {
					list.push({
						convId,
						id: msg.id,
						text: blocksToPlainText(msg.blocks),
					});
				}
			}
		}
		return list;
	}, [messagesById, bookmarkedIds]);

	const handleExportLibrary = async () => {
		if (savedMessages.length === 0) return;
		const md = [
			"# OpenGPT Library",
			"",
			`Exported ${new Date().toLocaleString()}`,
			"",
			...savedMessages.map(
				(item, idx) =>
					`## ${idx + 1}. Saved snippet\n\n${item.text}\n`,
			),
		].join("\n");
		try {
			await getDesktopApi().saveFile("opengpt-library.md", md);
		} catch {
			// ignore when bridge unavailable
		}
	};

	return (
		<main className="min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-6">
			<div className="mx-auto max-w-3xl space-y-6">
				<div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/70 pb-4">
					<div>
						<h1 className="text-2xl font-semibold tracking-tight text-foreground">
							Library
						</h1>
						<p className="mt-1 text-xs text-muted-foreground">
							Saved responses across your conversations.
						</p>
					</div>
					{savedMessages.length > 0 ? (
						<button
							type="button"
							onClick={() => void handleExportLibrary()}
							className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
						>
							<Download className="size-3.5" />
							Export .md
						</button>
					) : null}
				</div>

				{savedMessages.length === 0 ? (
					<div className="py-16 text-center text-sm text-muted-foreground">
						Your Library is empty. Use{" "}
						<span className="font-medium text-foreground">… → Save to Library</span>{" "}
						on any assistant reply.
					</div>
				) : (
					<div className="divide-y divide-border/70">
						{savedMessages.map((item) => (
							<article key={item.id} className="py-5 first:pt-1">
								<div className="mb-2 flex items-center justify-between gap-2">
									<button
										type="button"
										onClick={() => setActiveConversationId(item.convId)}
										className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
									>
										Open conversation →
									</button>
									<div className="flex items-center gap-1">
										<button
											type="button"
											onClick={() =>
												openCanvas({
													title: "Library item",
													language: "markdown",
													content: item.text,
												})
											}
											className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
										>
											<CanvasIcon className="size-3.5" />
											Canvas
										</button>
										<button
											type="button"
											onClick={() => toggleBookmark(item.id)}
											className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-rose-500"
										>
											<Bookmark className="size-3.5" />
											Remove
										</button>
									</div>
								</div>
								<div className="max-h-52 overflow-hidden text-sm text-foreground/90">
									<Response>{item.text.slice(0, 600)}</Response>
								</div>
							</article>
						))}
					</div>
				)}
			</div>
		</main>
	);
}

function readFileAsBase64(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			const res = typeof reader.result === "string" ? reader.result : "";
			const comma = res.indexOf(",");
			resolve(comma >= 0 ? res.slice(comma + 1) : "");
		};
		reader.onerror = () => reject(reader.error ?? new Error("read failed"));
		reader.readAsDataURL(file);
	});
}

function ProjectWorkspaceView({ projectId }: { projectId: string }) {
	const projects = useChatStore((s) => s.projects);
	const conversations = useChatStore((s) => s.conversations);
	const projectFiles = useChatStore((s) => s.projectFilesById[projectId] ?? []);
	const createConversation = useChatStore((s) => s.createConversation);
	const sendMessage = useChatStore((s) => s.sendMessage);
	const updateProject = useChatStore((s) => s.updateProject);
	const deleteProject = useChatStore((s) => s.deleteProject);
	const loadProjectFiles = useChatStore((s) => s.loadProjectFiles);
	const addProjectFile = useChatStore((s) => s.addProjectFile);
	const deleteProjectFile = useChatStore((s) => s.deleteProjectFile);
	const settings = useSettingsStore((s) => s.settings);
	const setActiveView = useUiStore((s) => s.setActiveView);
	const setActiveConversationId = useUiStore((s) => s.setActiveConversationId);
	const openFilePreview = useUiStore((s) => s.openFilePreview);

	const project = projects.find((p) => p.id === projectId);
	const [instructions, setInstructions] = useState(project?.instructions ?? "");
	const [savedNote, setSavedNote] = useState(false);
	const [uploadingCount, setUploadingCount] = useState(0);
	const [dragOver, setDragOver] = useState(false);
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	useEffect(() => {
		setInstructions(project?.instructions ?? "");
	}, [project?.instructions]);

	useEffect(() => {
		void loadProjectFiles(projectId);
	}, [projectId, loadProjectFiles]);

	if (!project) {
		return (
			<main className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
				Project not found.
			</main>
		);
	}

	const projectChats = conversations.filter(
		(c) => c.projectId === project.id && c.archivedAt == null,
	);

	const handleUploadFiles = async (fileList: FileList | null) => {
		if (!fileList || fileList.length === 0) return;
		const files = Array.from(fileList);
		setUploadingCount((c) => c + files.length);
		try {
			await Promise.all(
				files.map(async (file) => {
					try {
						const base64 = await readFileAsBase64(file);
						const kind = file.type.startsWith("image/") ? "image" : "document";
						await addProjectFile({
							projectId: project.id,
							name: file.name,
							mimeType: file.type || "application/octet-stream",
							sizeBytes: file.size,
							kind,
							base64,
						});
					} finally {
						setUploadingCount((c) => Math.max(0, c - 1));
					}
				}),
			);
		} catch {
			setUploadingCount(0);
		}
	};

	const handleProjectChatSend = async ({
		text,
		mode,
		attachmentRefs,
		modelPromptPrefix,
	}: {
		text: string;
		mode: ComposerMode;
		attachmentRefs?: AttachmentRef[];
		modelPromptPrefix?: string;
	}) => {
		const conv = await createConversation({
			title: text.slice(0, 48),
			projectId: project.id,
			providerId: settings?.defaultProviderId ?? undefined,
			modelId: settings?.defaultModelId ?? undefined,
		});
		setActiveConversationId(conv.id);
		void sendMessage(conv.id, text, {
			mode,
			attachments: attachmentRefs,
			modelPromptPrefix,
		});
	};

	return (
		<main className="min-h-0 flex-1 overflow-y-auto px-4 py-8">
			<div className="mx-auto max-w-4xl space-y-6">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="flex items-center gap-3">
						<div
							className="flex size-10 items-center justify-center rounded-2xl border border-border bg-muted/40"
						>
							<Folder
								className="size-5"
								style={{ color: project.color ?? "#3b82f6" }}
							/>
						</div>
						<div>
							<h1 className="text-2xl font-semibold tracking-tight">
								{project.name}
							</h1>
							<p className="text-xs text-muted-foreground">
								{projectFiles.length} saved file{projectFiles.length === 1 ? "" : "s"} ·{" "}
								{projectChats.length} chat{projectChats.length === 1 ? "" : "s"} · Synced locally (unlimited files)
							</p>
						</div>
					</div>
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={async () => {
								const conv = await createConversation({
									projectId: project.id,
								});
								setActiveConversationId(conv.id);
							}}
							className="inline-flex items-center gap-1.5 rounded-xl bg-foreground px-3.5 py-2 text-xs font-medium text-background"
						>
							<Plus className="size-3.5" />
							New chat
						</button>
						<button
							type="button"
							aria-label="Delete project"
							onClick={async () => {
								await deleteProject(project.id);
								setActiveView("chat");
							}}
							className="inline-flex size-9 items-center justify-center rounded-xl border border-border text-muted-foreground hover:text-red-400"
						>
							<Trash2 className="size-4" />
						</button>
					</div>
				</div>

				{/* Inline ChatGPT-Projects style composer */}
				<div className="rounded-3xl border border-border bg-muted/15 p-3 sm:p-4">
					<p className="mb-2 px-1 text-xs font-medium text-muted-foreground">
						New chat in {project.name} — automatically uses all project files, instructions &amp; RAG memory
					</p>
					<Composer hideDisclaimer onCustomSubmit={handleProjectChatSend} />
				</div>

				<div className="grid gap-5 lg:grid-cols-2">
					{/* Unlimited Project Files Panel */}
					<div
						onDragOver={(e) => {
							e.preventDefault();
							setDragOver(true);
						}}
						onDragLeave={() => setDragOver(false)}
						onDrop={(e) => {
							e.preventDefault();
							setDragOver(false);
							void handleUploadFiles(e.dataTransfer.files);
						}}
						className={cn(
							"rounded-2xl border border-border bg-muted/20 p-4 transition-colors",
							dragOver && "border-blue-500 bg-blue-500/10",
						)}
					>
						<input
							ref={fileInputRef}
							type="file"
							multiple
							className="sr-only"
							onChange={(e) => {
								void handleUploadFiles(e.target.files);
								e.target.value = "";
							}}
						/>
						<div className="flex items-center justify-between gap-2">
							<div>
								<h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
									Project files (Unlimited)
								</h2>
								<p className="mt-0.5 text-[11px] text-muted-foreground">
									PDF, DOCX, PPTX, XLSX, TXT, Code, Images — indexed via FTS5 RAG
								</p>
							</div>
							<button
								type="button"
								onClick={() => fileInputRef.current?.click()}
								className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-[var(--sidebar-hover)]"
							>
								<Upload className="size-3.5" />
								{uploadingCount > 0 ? `Uploading (${uploadingCount})…` : "Add files"}
							</button>
						</div>

						{projectFiles.length === 0 ? (
							<button
								type="button"
								onClick={() => fileInputRef.current?.click()}
								className="mt-3 flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
							>
								<Upload className="mb-2 size-5 opacity-70" />
								<span className="font-medium">Drop any number of documents here or click to upload</span>
								<span className="mt-1 opacity-75">Saved permanently and available in every chat in this project</span>
							</button>
						) : (
							<div className="mt-3 flex max-h-64 flex-wrap gap-2 overflow-y-auto pr-1">
								{projectFiles.map((file) => (
									<AttachmentChip
										key={file.id}
										name={file.name}
										mimeType={file.mimeType}
										sizeBytes={file.sizeBytes}
										kind={file.kind}
										className="max-w-full flex-1 basis-[210px]"
										onClick={() =>
											openFilePreview({
												fileId: file.id,
												name: file.name,
												mimeType: file.mimeType,
												sizeBytes: file.sizeBytes,
												kind: file.kind,
												text: file.extractedText,
												onDelete: () => deleteProjectFile(project.id, file.id),
											})
										}
										onRemove={() => void deleteProjectFile(project.id, file.id)}
									/>
								))}
							</div>
						)}
					</div>

					{/* Project Instructions Panel */}
					<div className="flex flex-col rounded-2xl border border-border bg-muted/20 p-4">
						<label
							htmlFor="project-instructions"
							className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
						>
							Instructions
						</label>
						<p className="mt-0.5 text-[11px] text-muted-foreground">
							Tailor how OpenGPT responds across every chat in this project
						</p>
						<textarea
							id="project-instructions"
							rows={6}
							value={instructions}
							onChange={(e) => setInstructions(e.target.value)}
							placeholder="Add persistent context, persona, exam goals, or coding rules for every chat in this project…"
							className="mt-3 min-h-[140px] w-full flex-1 rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none"
						/>
						<div className="mt-3 flex items-center justify-end gap-2">
							{savedNote ? (
								<span className="inline-flex items-center gap-1 text-xs text-emerald-500">
									<Check className="size-3.5" />
									Saved
								</span>
							) : null}
							<button
								type="button"
								onClick={() => {
									void updateProject(project.id, {
										instructions: instructions.trim() || null,
									});
									setSavedNote(true);
									window.setTimeout(() => setSavedNote(false), 1600);
								}}
								className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-[var(--sidebar-hover)]"
							>
								Save instructions
							</button>
						</div>
					</div>
				</div>

				<div>
					<h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
						Chats in {project.name}
					</h2>
					{projectChats.length === 0 ? (
						<p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
							No chats in this project yet. Start one above using all your project files.
						</p>
					) : (
						<ul className="space-y-1.5">
							{projectChats.map((c) => (
								<li key={c.id}>
									<button
										type="button"
										onClick={() => setActiveConversationId(c.id)}
										className="flex w-full items-center justify-between rounded-xl border border-border px-4 py-3 text-left text-sm font-medium hover:bg-[var(--sidebar-hover)]"
									>
										<span className="truncate">{c.title}</span>
										<span className="text-xs text-muted-foreground">Open →</span>
									</button>
								</li>
							))}
						</ul>
					)}
				</div>
			</div>
		</main>
	);
}

export function App() {
	const createConversation = useChatStore((s) => s.createConversation);
	const sendMessage = useChatStore((s) => s.sendMessage);
	const loadMessages = useChatStore((s) => s.loadMessages);
	const settings = useSettingsStore((s) => s.settings);

	const activeConversationId = useUiStore((s) => s.activeConversationId);
	const setActiveConversationId = useUiStore((s) => s.setActiveConversationId);
	const activeView = useUiStore((s) => s.activeView);
	const activeProjectId = useUiStore((s) => s.activeProjectId);
	const temporaryChat = useUiStore((s) => s.temporaryChat);
	const tempMessages = useUiStore((s) => s.tempMessages);
	const addTempMessage = useUiStore((s) => s.addTempMessage);
	const tempStreamingText = useUiStore((s) => s.tempStreamingText);
	const setTempStreamingText = useUiStore((s) => s.setTempStreamingText);
	const setComposerMode = useUiStore((s) => s.setComposerMode);

	const [starterText, setStarterText] = useState("");
	const [homeError, setHomeError] = useState<string | null>(null);

	useEffect(() => {
		if (activeConversationId) {
			void loadMessages(activeConversationId);
		}
	}, [activeConversationId, loadMessages]);

	const handleHomeSend = async ({
		text,
		mode,
		attachmentRefs,
		modelPromptPrefix,
	}: {
		text: string;
		mode: ComposerMode;
		attachmentRefs?: AttachmentRef[];
		modelPromptPrefix?: string;
	}): Promise<void> => {
		setHomeError(null);
		if (temporaryChat) {
			const userMsg = {
				id: globalThis.crypto.randomUUID(),
				role: "user" as const,
				text,
				createdAt: Date.now(),
			};
			const prior = useUiStore.getState().tempMessages;
			addTempMessage(userMsg);
			setTempStreamingText("Thinking…");
			try {
				const res = await getDesktopApi().sendTempChat({
					providerId: settings?.defaultProviderId ?? undefined,
					modelId: settings?.defaultModelId ?? undefined,
					mode,
					messages: [...prior, userMsg].map((m) => ({
						role: m.role,
						content: m.text,
					})),
				});
				addTempMessage({
					id: globalThis.crypto.randomUUID(),
					role: "assistant",
					text: res.text,
					createdAt: Date.now(),
				});
			} catch (err) {
				setHomeError(
					err instanceof Error
						? err.message
						: "Temporary chat request failed.",
				);
			} finally {
				setTempStreamingText(null);
			}
			return;
		}

		try {
			const conv = await createConversation({
				title: text.trim().slice(0, 48) || "New chat",
				providerId: settings?.defaultProviderId ?? undefined,
				modelId: settings?.defaultModelId ?? undefined,
			});
			setStarterText("");
			setActiveConversationId(conv.id);
			void sendMessage(conv.id, text, {
				mode,
				attachments: attachmentRefs,
				modelPromptPrefix,
			});
		} catch (error) {
			setHomeError(
				error instanceof Error && error.message === "no_model_configured"
					? "No model configured. Connect OpenCode or add an API key in Settings."
					: "Could not start conversation. Please try again.",
			);
		}
	};

	const renderBody = () => {
		if (activeView === "brain") return <BrainView />;
		if (activeView === "library") return <LibraryView />;
		if (activeView === "project" && activeProjectId) {
			return <ProjectWorkspaceView projectId={activeProjectId} />;
		}

		if (activeConversationId) {
			return (
				<div className="flex h-full min-h-0 flex-1 flex-col">
					<main
						data-testid="thread-placeholder"
						className="flex min-h-0 flex-1 flex-col overflow-hidden"
					>
						<MessageList
							key={activeConversationId}
							conversationId={activeConversationId}
						/>
					</main>
					<div data-testid="composer-slot">
						<Composer conversationId={activeConversationId} />
					</div>
				</div>
			);
		}

		if (temporaryChat) {
			return (
				<div className="flex min-h-0 flex-1 flex-col">
					<main className="min-h-0 flex-1 overflow-y-auto px-4 py-6">
						{tempMessages.length === 0 ? (
							<div className="flex h-full flex-col items-center justify-center text-center">
								<div className="mb-3 flex size-11 items-center justify-center rounded-full bg-purple-500/15 text-purple-400">
									<TemporaryChatIcon className="size-6" />
								</div>
								<h1 className="text-xl font-semibold">Temporary Chat</h1>
								<p className="mt-2 max-w-md text-sm text-muted-foreground">
									This chat won&apos;t appear in your history, use memory, or be
									saved to local SQLite.
								</p>
							</div>
						) : (
							<div className="mx-auto flex max-w-3xl flex-col gap-6">
								{tempMessages.map((m) =>
									m.role === "user" ? (
										<div
											key={m.id}
											className="ml-auto max-w-[75%] rounded-[22px] bg-[var(--surface-bubble)] px-4 py-2.5 text-[15px]"
										>
											{m.text}
										</div>
									) : (
										<div key={m.id} className="w-full text-[15px] leading-7">
											<Response>{m.text}</Response>
										</div>
									),
								)}
								{tempStreamingText ? (
									<div className="w-full text-[15px] leading-7">
										<Response>{tempStreamingText}</Response>
									</div>
								) : null}
							</div>
						)}
					</main>
					<Composer onCustomSubmit={handleHomeSend} />
				</div>
			);
		}

		return (
			<main className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 pb-8">
				<div className="w-full max-w-3xl space-y-6">
					<div className="flex flex-col items-center text-center">
						<div className="mb-2 flex items-center gap-2 text-muted-foreground">
							<ChatGPTLogo className="size-5 text-foreground" />
							<h1 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
								OpenGPT
							</h1>
						</div>
						<p className="text-[26px] font-semibold tracking-tight text-foreground sm:text-[30px]">
							What can I help with?
						</p>
					</div>

					{homeError ? (
						<p
							role="alert"
							className="mx-auto max-w-xl rounded-xl border border-border bg-muted px-4 py-2.5 text-center text-sm text-foreground"
						>
							{homeError}
						</p>
					) : null}

					<Composer
						onCustomSubmit={handleHomeSend}
						initialText={starterText}
						hideDisclaimer
					/>

					<div className="flex flex-wrap items-center justify-center gap-2">
						{SUGGESTION_CHIPS.map((chip) => {
							const Icon = chip.icon;
							return (
								<button
									key={chip.label}
									type="button"
									onClick={() => {
										setComposerMode(chip.mode);
										setStarterText(chip.prompt);
									}}
									className="inline-flex items-center gap-2 rounded-full border border-border bg-transparent px-3.5 py-2 text-[13px] font-medium text-foreground/90 transition-colors hover:bg-[var(--sidebar-hover)]"
								>
									<Icon className={`size-4 ${chip.colorClass}`} />
									<span>{chip.label}</span>
								</button>
							);
						})}
					</div>

					<p className="text-center text-[11px] text-muted-foreground">
						OpenGPT can make mistakes. Check important info.
					</p>
				</div>
			</main>
		);
	};

	return (
		<AppShell
			activeConversationId={activeConversationId ?? undefined}
			modelSlot={<ModelSelector conversationId={activeConversationId ?? undefined} />}
		>
			{renderBody()}
		</AppShell>
	);
}
