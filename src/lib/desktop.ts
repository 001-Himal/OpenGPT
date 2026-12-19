import type { ModelProfile, StreamStep } from "./providers/types";
import type {
	AttachmentRef,
	BrainCategory,
	BrainEntry,
	BrainEntryType,
	Conversation,
	ConversationSummaryItem,
	Memory,
	MemoryLayer,
	Message,
	Project,
	ProjectFileItem,
	ProviderKind,
	Settings,
} from "../types/index";

export interface OpencodeStatusInfo {
	installed: boolean;
	connected: boolean;
	version: string | null;
	serviceUrl: string | null;
	providers: Array<{ id: string; name: string; activation: string }>;
	modelCount: number;
	error?: string;
}

export interface ProviderInfo {
	id: string;
	name: string;
	kind: ProviderKind;
	configured: boolean;
	envKey?: string;
}

export interface ModelsResponse {
	providers: ProviderInfo[];
	models: ModelProfile[];
	opencodeStatus?: OpencodeStatusInfo;
}

export interface ChatStreamEvent {
	conversationId: string;
	type:
		| "text-delta"
		| "reasoning-delta"
		| "step"
		| "usage"
		| "error"
		| "done"
		| "model-switched";
	text?: string;
	step?: StreamStep;
	code?: string;
	message?: string;
	usage?: Record<string, unknown>;
	assistantMessageId?: string;
	providerId?: string;
	modelId?: string;
	displayName?: string;
}

export interface SpeechVoiceInfo {
	id: string;
	label: string;
	gender: string;
	accent: string;
}

export interface SpeechStatusInfo {
	workerReady: boolean;
	whisper: {
		available: boolean;
		handyDir: string | null;
		modelPath: string | null;
		modelName: string | null;
		loaded: boolean;
		error: string | null;
	};
	tts: {
		available: boolean;
		modelPath: string | null;
		voicesPath: string | null;
		loaded: boolean;
		error: string | null;
	};
	voices: SpeechVoiceInfo[];
	error?: string;
}

export interface StudyMasteryItem {
	id: string;
	topic: string;
	questionKey: string;
	correctCount: number;
	wrongCount: number;
	streak: number;
	easeFactor: number;
	intervalDays: number;
	nextReviewAt: number;
	lastReviewedAt: number;
	conversationId: string | null;
	createdAt: number;
	updatedAt: number;
}

export interface ModelHealthInfo {
	cooldowns: Array<{ key: string; secondsLeft: number }>;
}

export interface HimalDesktopApi {
	isDesktop: boolean;
	getSettings: () => Promise<Settings>;
	saveSettings: (patch: Partial<Settings>) => Promise<Settings>;
	listConversations: () => Promise<Conversation[]>;
	createConversation: (input: {
		id?: string;
		title?: string;
		projectId?: string | null;
		providerId: string;
		modelId: string;
		agentMode?: "chat" | "workspace";
	}) => Promise<Conversation>;
	updateConversation: (
		id: string,
		patch: Partial<Conversation>,
	) => Promise<Conversation | null>;
	deleteConversation: (id: string) => Promise<void>;
	searchConversations: (
		query: string,
	) => Promise<Array<{ conversationId: string; title: string; snippet: string }>>;
	listMessages: (conversationId: string) => Promise<Message[]>;
	upsertMessage: (msg: Partial<Message> & { id: string; conversationId: string; role: Message["role"]; blocks: Message["blocks"] }) => Promise<Message>;
	listProjects: () => Promise<Project[]>;
	upsertProject: (project: {
		id?: string;
		name: string;
		description?: string | null;
		instructions?: string | null;
		folderPath?: string | null;
		color?: string | null;
	}) => Promise<Project>;
	deleteProject: (id: string) => Promise<void>;
	listProjectFiles: (projectId: string) => Promise<ProjectFileItem[]>;
	addProjectFile: (payload: {
		projectId: string;
		name: string;
		mimeType: string;
		sizeBytes: number;
		kind: string;
		base64: string;
		previewText?: string;
	}) => Promise<ProjectFileItem>;
	deleteProjectFile: (fileId: string) => Promise<{ ok: boolean }>;
	listMemories: () => Promise<Memory[]>;
	addMemory: (input: {
		id?: string;
		layer?: MemoryLayer;
		subject: string;
		content: string;
		sourceConversationId?: string | null;
	}) => Promise<Memory>;
	deleteMemory: (id: string) => Promise<void>;
	listBrain: () => Promise<{
		categories: BrainCategory[];
		entries: BrainEntry[];
		summaries: ConversationSummaryItem[];
		brainDir: string;
	}>;
	upsertBrainEntry: (input: {
		id?: string;
		categoryPath: string;
		categoryName?: string;
		topicKey?: string;
		title: string;
		content: string;
		entryType?: BrainEntryType;
	}) => Promise<BrainEntry>;
	deleteBrainEntry: (id: string) => Promise<{ ok: boolean }>;
	upsertBrainCategory: (input: {
		path: string;
		name?: string;
		color?: string | null;
		description?: string | null;
	}) => Promise<BrainCategory>;
	deleteBrainCategory: (id: string) => Promise<{ ok: boolean }>;
	openBrainFolder: () => Promise<{ ok: boolean; dir: string }>;
	listStudyMastery: () => Promise<StudyMasteryItem[]>;
	recordQuizAttempt: (input: {
		topic: string;
		questionKey: string;
		correct: boolean;
		conversationId?: string | null;
	}) => Promise<StudyMasteryItem>;
	deleteStudyMastery: (id: string) => Promise<{ ok: boolean }>;
	brainChat: (payload: {
		providerId: string;
		modelId: string;
		messages: Array<{ role: "user" | "assistant"; content: string }>;
	}) => Promise<{
		reply: string;
		actionsApplied: string[];
		changed: boolean;
	}>;
	getOpencodeStatus: (refresh?: boolean) => Promise<OpencodeStatusInfo>;
	launchOpencode: () => Promise<OpencodeStatusInfo>;
	listModels: (refresh?: boolean) => Promise<ModelsResponse>;
	getModelHealth: () => Promise<ModelHealthInfo>;
	clearModelCooldowns: () => Promise<{ ok: boolean }>;
	getProviderKeyState: () => Promise<{
		configuredKeys: string[];
		custom: {
			name?: string;
			baseUrl: string;
			modelId: string;
			displayName?: string;
			hasApiKey: boolean;
		} | null;
	}>;
	setProviderKey: (
		providerId: string,
		apiKey: string,
	) => Promise<ReturnType<HimalDesktopApi["getProviderKeyState"]> extends Promise<infer R> ? R : never>;
	setCustomProvider: (
		custom: {
			name?: string;
			baseUrl: string;
			apiKey?: string;
			modelId: string;
			displayName?: string;
		} | null,
	) => Promise<ReturnType<HimalDesktopApi["getProviderKeyState"]> extends Promise<infer R> ? R : never>;
	sendChat: (payload: {
		conversationId: string;
		userMessageId: string;
		displayText: string;
		wireText?: string;
		mode?: string;
		attachments?: AttachmentRef[];
		appendUserMessage: boolean;
		editedFromId?: string | null;
	}) => Promise<void>;
	stopChat: (conversationId: string) => Promise<void>;
	sendTempChat: (payload: {
		providerId?: string | null;
		modelId?: string | null;
		mode?: string;
		messages: Array<{ role: "user" | "assistant"; content: string }>;
	}) => Promise<{ text: string; providerId: string; modelId: string }>;
	onChatEvent: (listener: (ev: ChatStreamEvent) => void) => () => void;
	parseFile: (payload: {
		name: string;
		mimeType: string;
		base64: string;
	}) => Promise<{ name: string; sizeBytes: number; text: string; localPath?: string }>;
	readFilePreview: (payload: {
		fileId?: string;
		localPath?: string;
		mimeType?: string;
	}) => Promise<{ text: string; imageDataUrl?: string }>;
	webSearch: (
		query: string,
	) => Promise<Array<{ title: string; url: string; snippet: string }>>;
	saveFile: (
		defaultName: string,
		content: string,
	) => Promise<{ saved: boolean; path?: string }>;
	exportAll: () => Promise<unknown>;
	importBundle: (bundle: unknown) => Promise<{ imported: number; skipped: number }>;
	wipeAll: () => Promise<{ ok: boolean }>;
	getSpeechStatus: () => Promise<SpeechStatusInfo>;
	transcribeSpeech: (payload: {
		pcmFloat32Base64?: string;
		wavBase64?: string;
	}) => Promise<{ text: string; durationMs: number }>;
	synthesizeSpeech: (payload: {
		text: string;
		voice?: string;
		speed?: number;
	}) => Promise<{
		wavBase64: string;
		sampleRate: number;
		durationSec: number;
		voice: string;
	}>;
	onDesktopCommand: (listener: (cmd: string) => void) => () => void;
}

declare global {
	interface Window {
		himal?: HimalDesktopApi;
	}
}

export function getDesktopApi(): HimalDesktopApi {
	if (typeof window !== "undefined" && window.himal) {
		return window.himal;
	}
	throw new Error("OpenGPT Desktop IPC bridge is unavailable.");
}
