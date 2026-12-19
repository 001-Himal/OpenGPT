import { create } from "zustand";

import { getDesktopApi, type ChatStreamEvent } from "../lib/desktop";
import type { StreamStep } from "../lib/providers/types";
import type {
	AttachmentRef,
	Conversation,
	Memory,
	MemoryLayer,
	Message,
	Project,
	ProjectFileItem,
} from "../types/index";
import { useSettingsStore } from "./settings-store";
import { useUiStore } from "./ui-store";

export interface ChatStreamingState {
	conversationId: string;
	userMessageId: string;
	text: string;
	reasoning: string;
	steps: StreamStep[];
	startedAt: number;
	thinkingStartedAt?: number;
	thinkingEndedAt?: number;
}

export interface StreamErrorState {
	conversationId: string;
	code: string;
	message?: string;
}

export interface SendMessageOptions {
	existingUserMessageId?: string;
	modelPromptPrefix?: string;
	mode?: string;
	attachments?: AttachmentRef[];
	editedFromId?: string | null;
}

export interface ChatStoreState {
	conversations: Conversation[];
	projects: Project[];
	projectFilesById: Record<string, ProjectFileItem[]>;
	memories: Memory[];
	messagesById: Record<string, Message[]>;
	streaming: ChatStreamingState | null;
	streamError: StreamErrorState | null;
	queuedIds: string[];

	initListeners: () => () => void;
	loadAll: () => Promise<void>;
	loadConversations: () => Promise<void>;
	loadProjects: () => Promise<void>;
	loadMemories: () => Promise<void>;
	loadMessages: (conversationId: string) => Promise<void>;
	sendMessage: (
		conversationId: string,
		text: string,
		opts?: SendMessageOptions,
	) => Promise<void>;
	stopStreaming: () => void;
	regenerate: (assistantMessageId: string) => Promise<void>;
	editUserMessage: (messageId: string, newText: string) => Promise<void>;
	setConversationModel: (
		conversationId: string,
		providerId: string,
		modelId: string,
	) => Promise<void>;
	createConversation: (input?: {
		title?: string;
		providerId?: string;
		modelId?: string;
		projectId?: string | null;
	}) => Promise<Conversation>;
	renameConversation: (id: string, title: string) => Promise<void>;
	pinConversation: (id: string, pinned: boolean) => Promise<void>;
	setConversationProject: (id: string, projectId: string | null) => Promise<void>;
	branchConversation: (
		conversationId: string,
		upToMessageId: string,
	) => Promise<Conversation | null>;
	archiveConversation: (id: string, archived: boolean) => Promise<void>;
	deleteConversation: (id: string) => Promise<void>;
	createProject: (input: {
		name: string;
		description?: string;
		instructions?: string;
		color?: string;
	}) => Promise<Project>;
	updateProject: (
		id: string,
		patch: Partial<Pick<Project, "name" | "description" | "instructions" | "color">>,
	) => Promise<void>;
	deleteProject: (id: string) => Promise<void>;
	loadProjectFiles: (projectId: string) => Promise<void>;
	addProjectFile: (payload: {
		projectId: string;
		name: string;
		mimeType: string;
		sizeBytes: number;
		kind: string;
		base64: string;
		previewText?: string;
	}) => Promise<ProjectFileItem>;
	deleteProjectFile: (projectId: string, fileId: string) => Promise<void>;
	addMemory: (input: {
		layer?: MemoryLayer;
		subject: string;
		content: string;
	}) => Promise<Memory>;
	deleteMemory: (id: string) => Promise<void>;
}

function blocksToPlainText(message: Message): string {
	const parts: string[] = [];
	for (const block of message.blocks ?? []) {
		if (block.type === "text") parts.push(block.text);
		else if (block.type === "markdown") parts.push(block.markdown);
		else if (block.type === "code") parts.push(block.code);
	}
	return parts.join("\n");
}

function isClientModelBlacklisted(
	blacklist: string[] | undefined,
	providerId: string | undefined,
	modelId: string | undefined,
): boolean {
	if (!modelId || !blacklist || blacklist.length === 0) return false;
	const fullKey = providerId ? `${providerId}:${modelId}` : modelId;
	return blacklist.includes(fullKey) || blacklist.includes(modelId);
}

async function resolveModel(input?: {
	providerId?: string;
	modelId?: string;
}): Promise<{ providerId: string; modelId: string }> {
	const settings = useSettingsStore.getState().settings;
	const blacklist = settings?.blacklistedModels ?? [];
	if (
		input?.providerId &&
		input?.modelId &&
		!isClientModelBlacklisted(blacklist, input.providerId, input.modelId)
	) {
		return { providerId: input.providerId, modelId: input.modelId };
	}
	if (
		settings?.defaultProviderId &&
		settings?.defaultModelId &&
		!isClientModelBlacklisted(
			blacklist,
			settings.defaultProviderId,
			settings.defaultModelId,
		)
	) {
		return {
			providerId: settings.defaultProviderId,
			modelId: settings.defaultModelId,
		};
	}
	const catalog = await getDesktopApi().listModels();
	const enabled = catalog.models.filter(
		(m) => m.enabled && !isClientModelBlacklisted(blacklist, m.providerId, m.id),
	);
	if (enabled.length === 0) throw new Error("no_model_configured");
	const autoRouterEnabled =
		(settings?.autoRouterEnabled ?? true) &&
		(settings?.autoSwitchTimeoutSec ?? 10) > 0;
	const preferredIds = autoRouterEnabled
		? [
				"google/gemma-4-31b-it:free",
				"z-ai/glm-5.3:free",
				"meta-llama/llama-3.3-70b-instruct:free",
				"openrouter/free",
				"llama-3.3-70b-versatile",
				"gemini-2.5-flash",
				"opencode/flint-v1.1-free",
			]
		: [
				"google/gemma-4-31b-it:free",
				"z-ai/glm-5.3:free",
				"meta-llama/llama-3.3-70b-instruct:free",
				"llama-3.3-70b-versatile",
				"gemini-2.5-flash",
				"opencode/flint-v1.1-free",
				"openrouter/free",
			];
	const chosen =
		preferredIds
			.map((id) => enabled.find((m) => m.id === id))
			.find(Boolean) ??
		enabled.find((m) => m.isFree) ??
		enabled[0]!;
	return { providerId: chosen.providerId, modelId: chosen.id };
}

export const useChatStore = create<ChatStoreState>()((set, get) => ({
	conversations: [],
	projects: [],
	projectFilesById: {},
	memories: [],
	messagesById: {},
	streaming: null,
	streamError: null,
	queuedIds: [],

	initListeners: () => {
		const api = getDesktopApi();
		return api.onChatEvent((ev: ChatStreamEvent) => {
			if (ev.type === "reasoning-delta") {
				const now = Date.now();
				set((s) => {
					if (!s.streaming || s.streaming.conversationId !== ev.conversationId) {
						return s;
					}
					return {
						streaming: {
							...s.streaming,
							reasoning: s.streaming.reasoning + (ev.text ?? ""),
							thinkingStartedAt: s.streaming.thinkingStartedAt ?? now,
						},
					};
				});
			} else if (ev.type === "text-delta") {
				const now = Date.now();
				set((s) => {
					if (!s.streaming || s.streaming.conversationId !== ev.conversationId) {
						return s;
					}
					const freezeThinkingAt =
						!s.streaming.text &&
						s.streaming.thinkingStartedAt &&
						!s.streaming.thinkingEndedAt
							? now
							: s.streaming.thinkingEndedAt;
					return {
						streaming: {
							...s.streaming,
							text: s.streaming.text + (ev.text ?? ""),
							thinkingEndedAt: freezeThinkingAt,
						},
					};
				});
			} else if (ev.type === "step" && ev.step) {
				const incoming = ev.step;
				set((s) => {
					if (!s.streaming || s.streaming.conversationId !== ev.conversationId) {
						return s;
					}
					const idx = s.streaming.steps.findIndex((st) => st.id === incoming.id);
					const nextSteps =
						idx >= 0
							? s.streaming.steps.map((st, i) => (i === idx ? incoming : st))
							: [...s.streaming.steps, incoming];
					return {
						streaming: {
							...s.streaming,
							steps: nextSteps,
						},
					};
				});
			} else if (ev.type === "model-switched" && ev.providerId && ev.modelId) {
				set((s) => ({
					conversations: s.conversations.map((c) =>
						c.id === ev.conversationId
							? { ...c, providerId: ev.providerId!, modelId: ev.modelId! }
							: c,
					),
				}));
			} else if (ev.type === "error") {
				set({
					streamError: {
						conversationId: ev.conversationId,
						code: ev.code ?? "provider_error",
						message: ev.message,
					},
				});
			} else if (ev.type === "done") {
				const uiState = useUiStore.getState();
				const isViewingThisChat =
					uiState.activeView === "chat" &&
					uiState.activeConversationId === ev.conversationId;
				if (!isViewingThisChat && ev.assistantMessageId) {
					uiState.markConversationUnread(ev.conversationId);
				}
				set((s) => ({
					streaming:
						s.streaming?.conversationId === ev.conversationId
							? null
							: s.streaming,
					conversations:
						ev.providerId && ev.modelId
							? s.conversations.map((c) =>
									c.id === ev.conversationId
										? { ...c, providerId: ev.providerId!, modelId: ev.modelId! }
										: c,
								)
							: s.conversations,
				}));
				void get().loadMessages(ev.conversationId);
				void get().loadConversations();
			}
		});
	},

	loadAll: async () => {
		const api = getDesktopApi();
		const [conversations, projects, memories] = await Promise.all([
			api.listConversations(),
			api.listProjects(),
			api.listMemories(),
		]);
		set({ conversations, projects, memories });
	},

	loadConversations: async () => {
		const conversations = await getDesktopApi().listConversations();
		set({ conversations });
	},

	loadProjects: async () => {
		const projects = await getDesktopApi().listProjects();
		set({ projects });
	},

	loadMemories: async () => {
		const memories = await getDesktopApi().listMemories();
		set({ memories });
	},

	loadMessages: async (conversationId) => {
		const rows = await getDesktopApi().listMessages(conversationId);
		set((s) => ({
			messagesById: { ...s.messagesById, [conversationId]: rows },
		}));
	},

	sendMessage: async (conversationId, text, opts) => {
		const api = getDesktopApi();
		const userMessageId =
			opts?.existingUserMessageId ?? globalThis.crypto.randomUUID();
		const appendUserMessage = !opts?.existingUserMessageId;

		if (appendUserMessage) {
			const now = Date.now();
			const optimistic: Message = {
				id: userMessageId,
				userId: "local-owner",
				conversationId,
				role: "user",
				blocks: [{ type: "text", text }],
				modelUsed: null,
				usage: null,
				editedFromId: opts?.editedFromId ?? null,
				attachments: opts?.attachments && opts.attachments.length > 0 ? opts.attachments : null,
				version: 1,
				createdAt: now,
				updatedAt: now,
				deletedAt: null,
			};
			set((s) => ({
				messagesById: {
					...s.messagesById,
					[conversationId]: [
						...(s.messagesById[conversationId] ?? []),
						optimistic,
					],
				},
			}));
		}

		set({
			streaming: {
				conversationId,
				userMessageId,
				text: "",
				reasoning: "",
				steps: [],
				startedAt: Date.now(),
			},
			streamError: null,
		});

		const wireText = opts?.modelPromptPrefix
			? `${opts.modelPromptPrefix}\n\n${text}`
			: undefined;

		await api.sendChat({
			conversationId,
			userMessageId,
			displayText: text,
			wireText,
			mode: opts?.mode,
			attachments: opts?.attachments,
			appendUserMessage,
			editedFromId: opts?.editedFromId ?? null,
		});
	},

	stopStreaming: () => {
		const active = get().streaming;
		if (!active) return;
		void getDesktopApi().stopChat(active.conversationId);
	},

	regenerate: async (assistantMessageId) => {
		let target: Message | undefined;
		for (const list of Object.values(get().messagesById)) {
			target = list.find((m) => m.id === assistantMessageId);
			if (target) break;
		}
		if (!target) return;
		const msgs = get().messagesById[target.conversationId] ?? [];
		const idx = msgs.findIndex((m) => m.id === target!.id);
		const preceding = [...msgs.slice(0, idx >= 0 ? idx : msgs.length)]
			.reverse()
			.find((m) => m.role === "user");
		if (!preceding) return;

		await get().sendMessage(target.conversationId, blocksToPlainText(preceding), {
			existingUserMessageId: preceding.id,
		});
	},

	editUserMessage: async (messageId, newText) => {
		let old: Message | undefined;
		for (const list of Object.values(get().messagesById)) {
			old = list.find((m) => m.id === messageId);
			if (old) break;
		}
		if (!old) return;
		await get().sendMessage(old.conversationId, newText, {
			editedFromId: old.editedFromId ?? old.id,
		});
	},

	setConversationModel: async (conversationId, providerId, modelId) => {
		const updated = await getDesktopApi().updateConversation(conversationId, {
			providerId,
			modelId,
		});
		if (!updated) return;
		set((s) => ({
			conversations: s.conversations.map((c) =>
				c.id === conversationId ? updated : c,
			),
		}));
	},

	createConversation: async (input) => {
		const { providerId, modelId } = await resolveModel(input);
		const created = await getDesktopApi().createConversation({
			title: input?.title?.trim() || "New chat",
			providerId,
			modelId,
			projectId: input?.projectId ?? null,
		});
		set((s) => ({ conversations: [created, ...s.conversations] }));
		return created;
	},

	renameConversation: async (id, title) => {
		const updated = await getDesktopApi().updateConversation(id, { title });
		if (!updated) return;
		set((s) => ({
			conversations: s.conversations.map((c) => (c.id === id ? updated : c)),
		}));
	},

	pinConversation: async (id, pinned) => {
		const updated = await getDesktopApi().updateConversation(id, { pinned });
		if (!updated) return;
		set((s) => ({
			conversations: s.conversations.map((c) => (c.id === id ? updated : c)),
		}));
	},

	setConversationProject: async (id, projectId) => {
		const updated = await getDesktopApi().updateConversation(id, { projectId });
		if (!updated) return;
		set((s) => ({
			conversations: s.conversations.map((c) => (c.id === id ? updated : c)),
		}));
	},

	branchConversation: async (conversationId, upToMessageId) => {
		const source = get().conversations.find((c) => c.id === conversationId);
		if (!source) return null;
		const msgs = get().messagesById[conversationId] ?? [];
		const idx = msgs.findIndex((m) => m.id === upToMessageId);
		const slice = idx >= 0 ? msgs.slice(0, idx + 1) : msgs;
		const title = source.title.startsWith("Branch · ")
			? source.title
			: `Branch · ${source.title}`;

		const created = await get().createConversation({
			title,
			providerId: source.providerId,
			modelId: source.modelId,
			projectId: source.projectId,
		});

		const api = getDesktopApi();
		const baseTs = Date.now();
		const cloned: Message[] = [];
		for (let i = 0; i < slice.length; i++) {
			const m = slice[i]!;
			const saved = await api.upsertMessage({
				id: globalThis.crypto.randomUUID(),
				conversationId: created.id,
				role: m.role,
				blocks: m.blocks,
				modelUsed: m.modelUsed,
				usage: m.usage,
				createdAt: baseTs + i,
			});
			cloned.push(saved);
		}
		set((s) => ({
			messagesById: { ...s.messagesById, [created.id]: cloned },
		}));
		return created;
	},

	archiveConversation: async (id, archived) => {
		const updated = await getDesktopApi().updateConversation(id, {
			archivedAt: archived ? Date.now() : null,
		});
		if (!updated) return;
		set((s) => ({
			conversations: s.conversations.map((c) => (c.id === id ? updated : c)),
		}));
	},

	deleteConversation: async (id) => {
		await getDesktopApi().deleteConversation(id);
		set((s) => {
			const nextMsgs = { ...s.messagesById };
			delete nextMsgs[id];
			return {
				conversations: s.conversations.filter((c) => c.id !== id),
				messagesById: nextMsgs,
			};
		});
	},

	createProject: async (input) => {
		const created = await getDesktopApi().upsertProject({
			name: input.name.trim() || "Untitled project",
			description: input.description?.trim() || null,
			instructions: input.instructions?.trim() || null,
			color: input.color ?? "#3b82f6",
		});
		set((s) => ({ projects: [created, ...s.projects] }));
		return created;
	},

	updateProject: async (id, patch) => {
		const prev = get().projects.find((p) => p.id === id);
		if (!prev) return;
		const updated = await getDesktopApi().upsertProject({
			id,
			name: patch.name ?? prev.name,
			description:
				patch.description !== undefined ? patch.description : prev.description,
			instructions:
				patch.instructions !== undefined ? patch.instructions : prev.instructions,
			color: patch.color ?? prev.color,
		});
		set((s) => ({
			projects: s.projects.map((p) => (p.id === id ? updated : p)),
		}));
	},

	deleteProject: async (id) => {
		await getDesktopApi().deleteProject(id);
		set((s) => {
			const nextFiles = { ...s.projectFilesById };
			delete nextFiles[id];
			return {
				projects: s.projects.filter((p) => p.id !== id),
				projectFilesById: nextFiles,
			};
		});
	},

	loadProjectFiles: async (projectId) => {
		const files = await getDesktopApi().listProjectFiles(projectId);
		set((s) => ({
			projectFilesById: { ...s.projectFilesById, [projectId]: files },
		}));
	},

	addProjectFile: async (payload) => {
		const created = await getDesktopApi().addProjectFile(payload);
		set((s) => ({
			projectFilesById: {
				...s.projectFilesById,
				[payload.projectId]: [
					created,
					...(s.projectFilesById[payload.projectId] ?? []),
				],
			},
		}));
		return created;
	},

	deleteProjectFile: async (projectId, fileId) => {
		await getDesktopApi().deleteProjectFile(fileId);
		set((s) => ({
			projectFilesById: {
				...s.projectFilesById,
				[projectId]: (s.projectFilesById[projectId] ?? []).filter(
					(f) => f.id !== fileId,
				),
			},
		}));
	},

	addMemory: async (input) => {
		const created = await getDesktopApi().addMemory({
			layer: input.layer ?? "profile",
			subject: input.subject.trim() || "Note",
			content: input.content.trim(),
		});
		set((s) => ({ memories: [created, ...s.memories] }));
		return created;
	},

	deleteMemory: async (id) => {
		await getDesktopApi().deleteMemory(id);
		set((s) => ({ memories: s.memories.filter((m) => m.id !== id) }));
	},
}));
