import { create } from "zustand";

export type ComposerMode =
	| "default"
	| "think"
	| "search"
	| "deep-research"
	| "create-image"
	| "canvas"
	| "study";

export type SidebarView = "chat" | "library" | "project" | "brain";

export type SettingsTabKey =
	| "general"
	| "personalization"
	| "speech"
	| "data"
	| "providers"
	| "privacy";

export interface CanvasState {
	open: boolean;
	title: string;
	language: string;
	content: string;
	viewMode: "edit" | "preview";
}

export interface TempMessage {
	id: string;
	role: "user" | "assistant";
	text: string;
	createdAt: number;
}

export interface ComposerAttachment {
	id: string;
	name: string;
	mimeType: string;
	sizeBytes: number;
	kind: "image" | "text" | "document";
	previewUrl?: string;
	textContent?: string;
	localPath?: string;
}

export interface FilePreviewTarget {
	fileId?: string;
	name: string;
	mimeType?: string;
	sizeBytes?: number;
	kind?: string;
	text?: string;
	imageUrl?: string;
	localPath?: string;
	onDelete?: () => Promise<void> | void;
}

const BOOKMARKS_KEY = "opengpt-bookmarked-messages";
const LEGACY_BOOKMARKS_KEY = "himal-bookmarked-messages";
const SPEECH_VOICE_KEY = "opengpt-speech-voice";
const LEGACY_SPEECH_VOICE_KEY = "himal-speech-voice";
const SPEECH_SPEED_KEY = "opengpt-speech-speed";

function loadInitialBookmarks(): string[] {
	if (typeof window === "undefined") return [];
	try {
		const raw =
			window.localStorage.getItem(BOOKMARKS_KEY) ??
			window.localStorage.getItem(LEGACY_BOOKMARKS_KEY);
		const parsed = raw ? (JSON.parse(raw) as unknown) : [];
		return Array.isArray(parsed)
			? parsed.filter((x): x is string => typeof x === "string")
			: [];
	} catch {
		return [];
	}
}

function loadInitialVoice(): string | null {
	if (typeof window === "undefined") return "af_heart";
	try {
		return (
			window.localStorage.getItem(SPEECH_VOICE_KEY) ??
			window.localStorage.getItem(LEGACY_SPEECH_VOICE_KEY) ??
			"af_heart"
		);
	} catch {
		return "af_heart";
	}
}

function loadInitialSpeechSpeed(): number {
	if (typeof window === "undefined") return 1.0;
	try {
		const raw = window.localStorage.getItem(SPEECH_SPEED_KEY);
		const parsed = raw ? Number(raw) : 1.0;
		return Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 2.0
			? parsed
			: 1.0;
	} catch {
		return 1.0;
	}
}

export interface UiStoreState {
	activeConversationId: string | null;
	activeView: SidebarView;
	activeProjectId: string | null;
	composerMode: ComposerMode;
	temporaryChat: boolean;
	tempMessages: TempMessage[];
	tempStreamingText: string | null;
	canvas: CanvasState;
	searchOpen: boolean;
	settingsOpen: boolean;
	settingsTab: SettingsTabKey;
	voiceOpen: boolean;
	shortcutsOpen: boolean;
	archivedOpen: boolean;
	newProjectOpen: boolean;
	shareConversationId: string | null;
	filePreview: FilePreviewTarget | null;
	quotedText: string | null;
	bookmarkedIds: string[];
	speakingMessageId: string | null;
	speechVoiceName: string | null;
	speechSpeed: number;

	setActiveConversationId: (id: string | null) => void;
	setActiveView: (view: SidebarView, projectId?: string | null) => void;
	setComposerMode: (mode: ComposerMode) => void;
	toggleTemporaryChat: (next?: boolean) => void;
	addTempMessage: (msg: TempMessage) => void;
	setTempStreamingText: (text: string | null) => void;
	clearTempMessages: () => void;
	openCanvas: (payload?: Partial<Omit<CanvasState, "open">>) => void;
	updateCanvas: (patch: Partial<CanvasState>) => void;
	closeCanvas: () => void;
	setSearchOpen: (open: boolean) => void;
	openSettings: (tab?: SettingsTabKey) => void;
	setSettingsOpen: (open: boolean) => void;
	setSettingsTab: (tab: SettingsTabKey) => void;
	setVoiceOpen: (open: boolean) => void;
	setShortcutsOpen: (open: boolean) => void;
	setArchivedOpen: (open: boolean) => void;
	setNewProjectOpen: (open: boolean) => void;
	setShareConversationId: (id: string | null) => void;
	openFilePreview: (target: FilePreviewTarget) => void;
	closeFilePreview: () => void;
	setQuotedText: (text: string | null) => void;
	toggleBookmark: (messageId: string) => void;
	setSpeakingMessageId: (id: string | null) => void;
	setSpeechVoiceName: (name: string | null) => void;
	setSpeechSpeed: (speed: number) => void;
}

export const useUiStore = create<UiStoreState>()((set, get) => ({
	activeConversationId: null,
	activeView: "chat",
	activeProjectId: null,
	composerMode: "default",
	temporaryChat: false,
	tempMessages: [],
	tempStreamingText: null,
	canvas: {
		open: false,
		title: "Untitled Canvas",
		language: "markdown",
		content: "",
		viewMode: "edit",
	},
	searchOpen: false,
	settingsOpen: false,
	settingsTab: "general",
	voiceOpen: false,
	shortcutsOpen: false,
	archivedOpen: false,
	newProjectOpen: false,
	shareConversationId: null,
	filePreview: null,
	quotedText: null,
	bookmarkedIds: loadInitialBookmarks(),
	speakingMessageId: null,
	speechVoiceName: loadInitialVoice(),
	speechSpeed: loadInitialSpeechSpeed(),

	setActiveConversationId: (id) =>
		set({ activeConversationId: id, activeView: "chat" }),

	setActiveView: (view, projectId = null) =>
		set({
			activeView: view,
			activeProjectId: projectId,
			...(view !== "chat" ? { activeConversationId: null } : {}),
		}),

	setComposerMode: (mode) => set({ composerMode: mode }),

	toggleTemporaryChat: (next) =>
		set((s) => {
			const val = next ?? !s.temporaryChat;
			return {
				temporaryChat: val,
				tempMessages: val ? s.tempMessages : [],
				tempStreamingText: null,
			};
		}),

	addTempMessage: (msg) =>
		set((s) => ({ tempMessages: [...s.tempMessages, msg] })),

	setTempStreamingText: (text) => set({ tempStreamingText: text }),

	clearTempMessages: () => set({ tempMessages: [], tempStreamingText: null }),

	openCanvas: (payload) =>
		set((s) => ({
			canvas: {
				...s.canvas,
				...payload,
				open: true,
			},
		})),

	updateCanvas: (patch) =>
		set((s) => ({ canvas: { ...s.canvas, ...patch } })),

	closeCanvas: () => set((s) => ({ canvas: { ...s.canvas, open: false } })),

	setSearchOpen: (open) => set({ searchOpen: open }),

	openSettings: (tab) =>
		set((s) => ({
			settingsOpen: true,
			settingsTab: tab ?? s.settingsTab,
		})),

	setSettingsOpen: (open) => set({ settingsOpen: open }),

	setSettingsTab: (tab) => set({ settingsTab: tab }),

	setVoiceOpen: (open) => set({ voiceOpen: open }),

	setShortcutsOpen: (open) => set({ shortcutsOpen: open }),

	setArchivedOpen: (open) => set({ archivedOpen: open }),

	setNewProjectOpen: (open) => set({ newProjectOpen: open }),

	setShareConversationId: (id) => set({ shareConversationId: id }),

	openFilePreview: (target) => set({ filePreview: target }),

	closeFilePreview: () => set({ filePreview: null }),

	setQuotedText: (text) => set({ quotedText: text }),

	toggleBookmark: (messageId) => {
		const prev = get().bookmarkedIds;
		const next = prev.includes(messageId)
			? prev.filter((id) => id !== messageId)
			: [messageId, ...prev];
		try {
			window.localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(next));
		} catch {
			// ignore storage failure
		}
		set({ bookmarkedIds: next });
	},

	setSpeakingMessageId: (id) => set({ speakingMessageId: id }),

	setSpeechVoiceName: (name) => {
		try {
			if (name) window.localStorage.setItem(SPEECH_VOICE_KEY, name);
			else window.localStorage.removeItem(SPEECH_VOICE_KEY);
		} catch {
			// ignore
		}
		set({ speechVoiceName: name });
	},

	setSpeechSpeed: (speed) => {
		const clamped = Math.max(0.5, Math.min(2.0, speed));
		try {
			window.localStorage.setItem(SPEECH_SPEED_KEY, String(clamped));
		} catch {
			// ignore
		}
		set({ speechSpeed: clamped });
	},
}));
