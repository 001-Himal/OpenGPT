import { contextBridge, ipcRenderer } from "electron";

export type StreamListener = (event: {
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
	step?: {
		id: string;
		kind: "thinking" | "search" | "fetch" | "tool" | "generating";
		label: string;
		detail?: string;
		status: "running" | "done" | "error";
		sources?: Array<{ title: string; url: string }>;
		durationMs?: number;
	};
	code?: string;
	message?: string;
	usage?: Record<string, unknown>;
	assistantMessageId?: string;
	modelId?: string;
}) => void;

const himalApi = {
	isDesktop: true,

	// Settings
	getSettings: () => ipcRenderer.invoke("settings:get"),
	saveSettings: (patch: Record<string, unknown>) =>
		ipcRenderer.invoke("settings:save", patch),

	// Conversations
	listConversations: () => ipcRenderer.invoke("conversations:list"),
	createConversation: (input: Record<string, unknown>) =>
		ipcRenderer.invoke("conversations:create", input),
	updateConversation: (id: string, patch: Record<string, unknown>) =>
		ipcRenderer.invoke("conversations:update", id, patch),
	deleteConversation: (id: string) =>
		ipcRenderer.invoke("conversations:delete", id),
	searchConversations: (query: string) =>
		ipcRenderer.invoke("conversations:search", query),

	// Messages
	listMessages: (conversationId: string) =>
		ipcRenderer.invoke("messages:list", conversationId),
	upsertMessage: (msg: Record<string, unknown>) =>
		ipcRenderer.invoke("messages:upsert", msg),

	// Projects
	listProjects: () => ipcRenderer.invoke("projects:list"),
	upsertProject: (project: Record<string, unknown>) =>
		ipcRenderer.invoke("projects:upsert", project),
	deleteProject: (id: string) => ipcRenderer.invoke("projects:delete", id),
	listProjectFiles: (projectId: string) =>
		ipcRenderer.invoke("projects:listFiles", projectId),
	addProjectFile: (payload: {
		projectId: string;
		name: string;
		mimeType: string;
		sizeBytes: number;
		kind: string;
		base64: string;
		previewText?: string;
	}) => ipcRenderer.invoke("projects:addFile", payload),
	deleteProjectFile: (fileId: string) =>
		ipcRenderer.invoke("projects:deleteFile", fileId),

	// Memories & Second Brain
	listMemories: () => ipcRenderer.invoke("memories:list"),
	addMemory: (input: Record<string, unknown>) =>
		ipcRenderer.invoke("memories:add", input),
	deleteMemory: (id: string) => ipcRenderer.invoke("memories:delete", id),
	listBrain: () => ipcRenderer.invoke("brain:list"),
	upsertBrainEntry: (input: Record<string, unknown>) =>
		ipcRenderer.invoke("brain:upsertEntry", input),
	deleteBrainEntry: (id: string) =>
		ipcRenderer.invoke("brain:deleteEntry", id),
	upsertBrainCategory: (input: Record<string, unknown>) =>
		ipcRenderer.invoke("brain:upsertCategory", input),
	deleteBrainCategory: (id: string) =>
		ipcRenderer.invoke("brain:deleteCategory", id),
	openBrainFolder: () => ipcRenderer.invoke("brain:openFolder"),
	listStudyMastery: () => ipcRenderer.invoke("study:list"),
	recordQuizAttempt: (input: {
		topic: string;
		questionKey: string;
		correct: boolean;
		conversationId?: string | null;
	}) => ipcRenderer.invoke("study:record", input),
	deleteStudyMastery: (id: string) => ipcRenderer.invoke("study:delete", id),
	brainChat: (payload: {
		providerId: string;
		modelId: string;
		messages: Array<{ role: "user" | "assistant"; content: string }>;
	}) => ipcRenderer.invoke("brain:chat", payload),

	// OpenCode & Models & Providers
	getOpencodeStatus: (refresh = false) =>
		ipcRenderer.invoke("opencode:status", refresh),
	launchOpencode: () => ipcRenderer.invoke("opencode:launch"),
	listModels: (refresh = false) => ipcRenderer.invoke("models:list", refresh),
	getModelHealth: () => ipcRenderer.invoke("models:health"),
	clearModelCooldowns: () => ipcRenderer.invoke("models:clearCooldowns"),
	getProviderKeyState: () => ipcRenderer.invoke("providers:getState"),
	setProviderKey: (providerId: string, apiKey: string) =>
		ipcRenderer.invoke("providers:setKey", providerId, apiKey),
	setCustomProvider: (custom: Record<string, unknown> | null) =>
		ipcRenderer.invoke("providers:setCustom", custom),

	// Streaming chat
	sendChat: (payload: {
		conversationId: string;
		userMessageId: string;
		displayText: string;
		wireText?: string;
		mode?: string;
		attachments?: unknown[];
		appendUserMessage: boolean;
		editedFromId?: string | null;
	}) => ipcRenderer.invoke("chat:send", payload),
	stopChat: (conversationId: string) =>
		ipcRenderer.invoke("chat:stop", conversationId),
	sendTempChat: (payload: {
		providerId?: string | null;
		modelId?: string | null;
		mode?: string;
		messages: Array<{ role: "user" | "assistant"; content: string }>;
	}) => ipcRenderer.invoke("chat:temp", payload),
	onChatEvent: (listener: StreamListener) => {
		const handler = (_: unknown, ev: Parameters<StreamListener>[0]) =>
			listener(ev);
		ipcRenderer.on("chat:event", handler);
		return () => ipcRenderer.removeListener("chat:event", handler);
	},

	// Files & Search
	parseFile: (payload: { name: string; mimeType: string; base64: string }) =>
		ipcRenderer.invoke("files:parse", payload),
	readFilePreview: (payload: {
		fileId?: string;
		localPath?: string;
		mimeType?: string;
	}) => ipcRenderer.invoke("files:readPreview", payload),
	webSearch: (query: string) => ipcRenderer.invoke("search:web", query),
	saveFile: (defaultName: string, content: string) =>
		ipcRenderer.invoke("files:saveDialog", defaultName, content),

	// Local Speech (Handy Whisper + Kokoro TTS)
	getSpeechStatus: () => ipcRenderer.invoke("speech:status"),
	transcribeSpeech: (payload: {
		pcmFloat32Base64?: string;
		wavBase64?: string;
	}) => ipcRenderer.invoke("speech:transcribe", payload),
	synthesizeSpeech: (payload: {
		text: string;
		voice?: string;
		speed?: number;
	}) => ipcRenderer.invoke("speech:tts", payload),

	// Export / Import / Wipe
	exportAll: () => ipcRenderer.invoke("data:export"),
	importBundle: (bundle: unknown) => ipcRenderer.invoke("data:import", bundle),
	wipeAll: () => ipcRenderer.invoke("data:wipe"),

	// Desktop triggers from main (e.g. Tray "New Chat" / Alt+Space)
	onDesktopCommand: (listener: (cmd: string) => void) => {
		const handler = (_: unknown, cmd: string) => listener(cmd);
		ipcRenderer.on("desktop:command", handler);
		return () => ipcRenderer.removeListener("desktop:command", handler);
	},
};

contextBridge.exposeInMainWorld("himal", himalApi);
