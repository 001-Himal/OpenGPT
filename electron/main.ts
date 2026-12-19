import { randomUUID } from "node:crypto";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import {
	app,
	BrowserWindow,
	dialog,
	globalShortcut,
	ipcMain,
	Menu,
	nativeImage,
	session,
	shell,
	Tray,
} from "electron";

import {
	assembleContext,
	budgetTokensForContextWindow,
} from "../src/lib/context/assemble";
import { parseBlocksForMessage } from "../src/lib/blocks";
import type { ChatMessageInput, StreamStep } from "../src/lib/providers/types";
import type {
	AttachmentRef,
	BrainEntryType,
	Conversation,
	Message,
	Settings,
} from "../src/types/index";
import {
	buildBrainPromptSnapshot,
	getBrainDir,
	runBrainManagerChat,
	runPostTurnBrainDream,
	shouldIncludeCrossChatRecall,
	syncBrainToDisk,
} from "./brain";
import { isModelBlacklisted, LocalDatabase } from "./db";
import { parseAttachmentBuffer } from "./files";
import {
	buildInteractionSystemPrompt,
	classifyIntent,
} from "./interaction-engine";
import {
	discoverOpencode,
	launchOpencodeService,
	shutdownOpencodeServer,
} from "./opencode";
import {
	listDesktopCatalog,
	LocalProviderKeyStore,
	streamDesktopChat,
} from "./providers";
import {
	decideEmptyBodyAction,
	HARD_MAX_TOOL_ROUNDS,
	MAX_ROUND_REASONING_CHARS,
	MAX_THINK_OFF_REASONING_CHARS,
	MAX_TOOL_CALLS_PER_ROUND,
	MAX_TOTAL_TOOL_CALLS,
	shouldAbortRunawayReasoning,
	SYNTHESIS_NUDGE_TEXT,
	truncateToolResultJson,
} from "./stream-recovery";
import { searchWebLocal } from "./search";
import {
	getSpeechStatus,
	initSpeechManager,
	prewarmSpeech,
	shutdownSpeechWorker,
	synthesizeSpeech,
	transcribeSpeech,
} from "./speech";
import { executeDesktopTool, getEnabledDesktopTools } from "./tools";

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let db: LocalDatabase;
let keyStore: LocalProviderKeyStore;
let dataDir: string;
const activeStreams = new Map<string, AbortController>();
/** Temporary in-memory cooldowns so rate-limited/quota'd models aren't slammed repeatedly. */
const modelCooldowns = new Map<string, number>();

function isCoolingDown(providerId: string, modelId: string): boolean {
	const now = Date.now();
	const exact = modelCooldowns.get(`${providerId}:${modelId}`) ?? 0;
	if (exact > now) return true;
	if (providerId === "opencode" && modelId.startsWith("opencode/")) {
		const pool = modelCooldowns.get("opencode-pool:opencode/*") ?? 0;
		if (pool > now) return true;
	}
	return false;
}

function markCooldown(
	providerId: string,
	modelId: string,
	ms: number,
	quotaExhausted = false,
): void {
	const until = Date.now() + Math.max(10_000, ms);
	modelCooldowns.set(`${providerId}:${modelId}`, until);
	if (quotaExhausted && providerId === "opencode" && modelId.startsWith("opencode/")) {
		modelCooldowns.set("opencode-pool:opencode/*", until);
	}
}

const isSingleInstance = app.requestSingleInstanceLock();
if (!isSingleInstance) {
	app.quit();
}

function getIconPath(): string | undefined {
	const candidates = [
		join(process.cwd(), "public", "icons", "icon-192.png"),
		join(__dirname, "..", "public", "icons", "icon-192.png"),
	];
	return candidates.find((p) => existsSync(p));
}

function createMainWindow(): BrowserWindow {
	const iconPath = getIconPath();
	const win = new BrowserWindow({
		width: 1280,
		height: 820,
		minWidth: 380,
		minHeight: 560,
		title: "OpenGPT",
		backgroundColor: "#0a0a0a",
		autoHideMenuBar: true,
		...(iconPath ? { icon: iconPath } : {}),
		webPreferences: {
			preload: join(__dirname, "preload.cjs"),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: false,
		},
	});

	win.webContents.setWindowOpenHandler(({ url }) => {
		if (/^https?:\/\//i.test(url)) {
			void shell.openExternal(url);
		}
		return { action: "deny" };
	});

	const devUrl = process.env.VITE_DEV_SERVER_URL;
	if (devUrl) {
		void win.loadURL(devUrl);
	} else {
		void win.loadFile(join(__dirname, "..", "dist", "index.html"));
	}

	win.on("closed", () => {
		if (mainWindow === win) mainWindow = null;
	});

	return win;
}

function focusOrCreateWindow(): BrowserWindow {
	if (mainWindow && !mainWindow.isDestroyed()) {
		if (mainWindow.isMinimized()) mainWindow.restore();
		mainWindow.show();
		mainWindow.focus();
		return mainWindow;
	}
	mainWindow = createMainWindow();
	return mainWindow;
}

function createTray(): void {
	const iconPath = getIconPath();
	const img = iconPath
		? nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
		: nativeImage.createEmpty();
	tray = new Tray(img);
	tray.setToolTip("OpenGPT");
	const menu = Menu.buildFromTemplate([
		{ label: "Open OpenGPT", click: () => focusOrCreateWindow() },
		{
			label: "New Chat",
			click: () => {
				const win = focusOrCreateWindow();
				win.webContents.send("desktop:command", "new-chat");
			},
		},
		{ type: "separator" },
		{ label: "Quit", click: () => app.quit() },
	]);
	tray.setContextMenu(menu);
	tray.on("click", () => focusOrCreateWindow());
}

function registerIpc(): void {
	ipcMain.handle("settings:get", () => db.getSettings());
	ipcMain.handle("settings:save", (_, patch) => db.saveSettings(patch));

	ipcMain.handle("conversations:list", () => db.listConversations());
	ipcMain.handle("conversations:create", (_, input) => {
		const id = (input?.id as string | undefined) ?? randomUUID();
		const settings = db.getSettings();
		let providerId = (input?.providerId as string | undefined) || "opencode";
		let modelId =
			(input?.modelId as string | undefined) ||
			"opencode/deepseek-v4.1-flash-free";
		if (isModelBlacklisted(settings.blacklistedModels, providerId, modelId)) {
			if (
				settings.defaultProviderId &&
				settings.defaultModelId &&
				!isModelBlacklisted(
					settings.blacklistedModels,
					settings.defaultProviderId,
					settings.defaultModelId,
				)
			) {
				providerId = settings.defaultProviderId;
				modelId = settings.defaultModelId;
			}
		}
		return db.createConversation({
			id,
			title: (input?.title as string | undefined) || "New chat",
			projectId: (input?.projectId as string | null | undefined) ?? null,
			providerId,
			modelId,
			agentMode: input?.agentMode === "workspace" ? "workspace" : "chat",
		});
	});
	ipcMain.handle("conversations:update", (_, id, patch) =>
		db.updateConversation(id, patch),
	);
	ipcMain.handle("conversations:delete", (_, id) => {
		db.deleteConversation(id);
		try {
			syncBrainToDisk(db, dataDir);
		} catch {
			// ignore disk sync failure
		}
		mainWindow?.webContents.send("desktop:command", "brain-updated");
	});
	ipcMain.handle("conversations:search", (_, query) =>
		db.searchConversations(String(query ?? "")),
	);

	ipcMain.handle("messages:list", (_, conversationId) =>
		db.listMessages(conversationId),
	);
	ipcMain.handle("messages:upsert", (_, msg) => db.upsertMessage(msg));

	ipcMain.handle("projects:list", () => db.listProjects());
	ipcMain.handle("projects:upsert", (_, project) => {
		const id = (project.id as string | undefined) ?? randomUUID();
		const projDir = join(dataDir, "projects", id, "files");
		mkdirSync(projDir, { recursive: true });
		return db.upsertProject({
			id,
			name: project.name,
			description: project.description,
			instructions: project.instructions,
			folderPath: project.folderPath ?? projDir,
			color: project.color,
		});
	});
	ipcMain.handle("projects:delete", (_, id) => db.deleteProject(id));
	ipcMain.handle("projects:listFiles", (_, projectId: string) =>
		db.listProjectFiles(projectId),
	);
	ipcMain.handle(
		"projects:addFile",
		async (
			_,
			payload: {
				projectId: string;
				name: string;
				mimeType: string;
				sizeBytes: number;
				kind: string;
				base64: string;
				previewText?: string;
			},
		) => {
			const project = db.getProject(payload.projectId);
			const filesDir = join(dataDir, "projects", payload.projectId, "files");
			mkdirSync(filesDir, { recursive: true });
			const buf = Buffer.from(payload.base64, "base64");
			const parsed = await parseAttachmentBuffer(
				payload.name,
				payload.mimeType || "application/octet-stream",
				buf,
				filesDir,
			);
			const extractedText = (parsed.text || payload.previewText || "").trim();
			const storagePath = parsed.localPath ?? join(filesDir, basename(payload.name));

			// Sync plain-text index copy + optional user-linked project folder
			if (extractedText) {
				try {
					writeFileSync(`${storagePath}.extracted.txt`, extractedText, "utf8");
				} catch {
					// ignore sidecar failure
				}
			}
			if (project?.folderPath && project.folderPath !== filesDir && existsSync(project.folderPath)) {
				try {
					const targetCopy = join(
						project.folderPath,
						basename(payload.name).replace(/[^a-zA-Z0-9._-]/g, "_"),
					);
					if (!existsSync(targetCopy)) copyFileSync(storagePath, targetCopy);
				} catch {
					// ignore custom folder sync failure
				}
			}

			return db.addProjectFile({
				id: randomUUID(),
				projectId: payload.projectId,
				name: payload.name,
				mimeType: payload.mimeType || "application/octet-stream",
				sizeBytes: payload.sizeBytes || parsed.sizeBytes || buf.length,
				kind: payload.kind || "document",
				storagePath,
				extractedText,
			});
		},
	);
	ipcMain.handle("projects:deleteFile", (_, fileId: string) => {
		const removed = db.deleteProjectFile(fileId);
		if (removed?.storagePath) {
			try {
				if (existsSync(removed.storagePath)) unlinkSync(removed.storagePath);
				if (existsSync(`${removed.storagePath}.extracted.txt`)) {
					unlinkSync(`${removed.storagePath}.extracted.txt`);
				}
			} catch {
				// ignore unlink errors
			}
		}
		return { ok: true };
	});

	ipcMain.handle("memories:list", () => db.listMemories());
	ipcMain.handle("memories:add", (_, input) =>
		db.addMemory({
			id: input.id ?? randomUUID(),
			layer: input.layer ?? "profile",
			subject: input.subject ?? "Note",
			content: input.content,
			sourceConversationId: input.sourceConversationId ?? null,
		}),
	);
	ipcMain.handle("memories:delete", (_, id) => db.deleteMemory(id));

	// Second Brain System (nested categories, dated decisions, disk sync)
	ipcMain.handle("brain:list", () => ({
		categories: db.listBrainCategories(),
		entries: db.listBrainEntries({ status: "all", limit: 1500 }),
		summaries: db.listConversationSummaries(30),
		brainDir: getBrainDir(dataDir),
	}));
	ipcMain.handle(
		"brain:upsertEntry",
		(
			_,
			input: {
				id?: string;
				categoryPath: string;
				categoryName?: string;
				topicKey?: string;
				title: string;
				content: string;
				entryType?: BrainEntryType;
			},
		) => {
			const entry = db.upsertBrainEntry(input);
			syncBrainToDisk(db, dataDir);
			return entry;
		},
	);
	ipcMain.handle("brain:deleteEntry", (_, id: string) => {
		db.deleteBrainEntry(id);
		syncBrainToDisk(db, dataDir);
		return { ok: true };
	});
	ipcMain.handle(
		"brain:upsertCategory",
		(
			_,
			input: {
				path: string;
				name?: string;
				color?: string | null;
				description?: string | null;
			},
		) => {
			const cat = db.ensureBrainCategoryPath(
				input.path,
				input.name,
				input.color,
				input.description,
			);
			syncBrainToDisk(db, dataDir);
			return cat;
		},
	);
	ipcMain.handle("brain:deleteCategory", (_, id: string) => {
		db.deleteBrainCategory(id);
		syncBrainToDisk(db, dataDir);
		return { ok: true };
	});
	ipcMain.handle("brain:openFolder", async () => {
		const dir = syncBrainToDisk(db, dataDir);
		await shell.openPath(dir);
		return { ok: true, dir };
	});
	ipcMain.handle("study:list", () => db.listStudyMastery(60));
	ipcMain.handle(
		"study:record",
		(
			_,
			input: {
				topic: string;
				questionKey: string;
				correct: boolean;
				conversationId?: string | null;
			},
		) => db.recordQuizAttempt(input),
	);
	ipcMain.handle("study:delete", (_, id: string) => {
		db.deleteStudyMastery(id);
		return { ok: true };
	});
	ipcMain.handle("models:health", () => {
		const now = Date.now();
		const activeCooldowns: Array<{ key: string; secondsLeft: number }> = [];
		for (const [key, until] of modelCooldowns.entries()) {
			if (until > now) {
				activeCooldowns.push({
					key,
					secondsLeft: Math.max(1, Math.ceil((until - now) / 1000)),
				});
			} else {
				modelCooldowns.delete(key);
			}
		}
		return { cooldowns: activeCooldowns };
	});
	ipcMain.handle("models:clearCooldowns", () => {
		modelCooldowns.clear();
		return { ok: true };
	});
	ipcMain.handle(
		"brain:chat",
		async (
			_,
			payload: {
				providerId: string;
				modelId: string;
				messages: Array<{ role: "user" | "assistant"; content: string }>;
			},
		) =>
			runBrainManagerChat({
				db,
				dataDir,
				keyStore,
				providerId: payload.providerId,
				modelId: payload.modelId,
				messages: payload.messages,
			}),
	);

	ipcMain.handle("opencode:status", async (_, refresh: boolean) => {
		const { status } = await discoverOpencode(Boolean(refresh));
		return status;
	});
	ipcMain.handle("opencode:launch", async () => launchOpencodeService());

	ipcMain.handle("models:list", async (_, refresh: boolean) => {
		const settings = db.getSettings();
		return listDesktopCatalog(
			keyStore,
			settings.paidModelsEnabled,
			Boolean(refresh),
		);
	});
	ipcMain.handle("providers:getState", () => keyStore.getPublicState());
	ipcMain.handle("providers:setKey", (_, providerId: string, apiKey: string) => {
		keyStore.setKey(providerId, apiKey);
		return keyStore.getPublicState();
	});
	ipcMain.handle("providers:setCustom", (_, custom) => {
		keyStore.setCustom(custom);
		return keyStore.getPublicState();
	});

	ipcMain.handle(
		"chat:send",
		async (
			event,
			payload: {
				conversationId: string;
				userMessageId: string;
				displayText: string;
				wireText?: string;
				mode?: string;
				attachments?: AttachmentRef[];
				appendUserMessage: boolean;
				editedFromId?: string | null;
			},
		) => {
			const conv = db.getConversation(payload.conversationId);
			if (!conv) {
				event.sender.send("chat:event", {
					conversationId: payload.conversationId,
					type: "error",
					code: "not_found",
					message: "Conversation not found",
				});
				return;
			}

			if (payload.appendUserMessage) {
				const cleanAttachments = (payload.attachments ?? []).map((a) => ({
					...a,
					// Trim previewText kept directly on message row so DB stays crisp while full text lives in RAG
					previewText: a.previewText ? a.previewText.slice(0, 24000) : undefined,
				}));
				db.upsertMessage({
					id: payload.userMessageId,
					conversationId: conv.id,
					role: "user",
					blocks: [{ type: "text", text: payload.displayText }],
					attachments: cleanAttachments.length > 0 ? cleanAttachments : null,
					editedFromId: payload.editedFromId ?? null,
				});
				for (const att of payload.attachments ?? []) {
					if (att.previewText && att.previewText.trim()) {
						db.indexRagDocument({
							sourceType: "chat_attachment",
							projectId: conv.projectId ?? null,
							conversationId: conv.id,
							fileId: att.fileId,
							title: att.name,
							text: att.previewText,
						});
					}
				}
				if (conv.title === "New chat") {
					db.updateConversation(conv.id, {
						title: payload.displayText.trim().slice(0, 46) || "New chat",
					});
				}
			}

			const settings = db.getSettings();
			const assistantPrefs = settings.assistantPrefs;
			const activeMode = payload.mode ?? "default";
			const intentPlan = classifyIntent(
				payload.displayText,
				activeMode,
				assistantPrefs,
			);
			const project = conv.projectId ? db.getProject(conv.projectId) : null;
			const projectFiles = conv.projectId ? db.listProjectFiles(conv.projectId) : [];
			const includeCrossChat =
				assistantPrefs.memoryEnabled &&
				shouldIncludeCrossChatRecall(payload.displayText);
			const enabledTools = getEnabledDesktopTools(
				assistantPrefs,
				includeCrossChat,
			);

			const ragHits = db.searchRag(payload.displayText, {
				projectId: conv.projectId,
				conversationId: conv.id,
				...(includeCrossChat
					? {}
					: { sourceTypes: ["project_file", "chat_attachment"] }),
				limit: 8,
			});

			const projectFilesSection =
				projectFiles.length > 0
					? "Project Knowledge Files (always available — use `search_documents` for deeper queries):\n" +
						projectFiles
							.map(
								(f, idx) =>
									`${idx + 1}. ${f.name} (${f.extractedText.length.toLocaleString()} chars extracted)`,
							)
							.join("\n")
					: null;

			const ragSection =
				ragHits.length > 0
					? "Relevant Local RAG Context (uploaded files, attachments & saved memories):\n" +
						ragHits
							.map(
								(h, idx) =>
									`[Doc ${idx + 1}: ${h.title} (${h.sourceType})]\n${h.content}`,
							)
							.join("\n\n")
					: null;

			const historyRows = db.listMessages(conv.id).map(
				(r): Message => ({
					...r,
					blocks: parseBlocksForMessage(r.blocks),
					attachments: (r.attachments as Message["attachments"]) ?? null,
				}),
			);

			// Replace the last user turn text with wireText (mode/file context) if supplied
			if (payload.wireText && historyRows.length > 0) {
				const last = historyRows[historyRows.length - 1];
				if (last && last.id === payload.userMessageId) {
					last.blocks = [{ type: "text", text: payload.wireText }];
				}
			}

			const catalog = await listDesktopCatalog(
				keyStore,
				settings.paidModelsEnabled,
			);
			const modelProfile = catalog.models.find(
				(m) => m.providerId === conv.providerId && m.id === conv.modelId,
			);
			const contextWindow =
				modelProfile?.contextWindow ??
				(conv.providerId === "opencode" ? 128000 : 32000);
			const budget = budgetTokensForContextWindow(contextWindow);

			const emitStep = (step: StreamStep) => {
				event.sender.send("chat:event", {
					conversationId: conv.id,
					type: "step",
					step,
				});
			};

			// Built-in live web search when Web Search / Deep Research composer mode is active
			let searchContextAddon = "";
			if (
				assistantPrefs.webSearchEnabled &&
				(activeMode === "search" || activeMode === "deep-research")
			) {
				const searchStepId = `pre-search-${randomUUID().slice(0, 8)}`;
				emitStep({
					id: searchStepId,
					kind: "search",
					label: `Searching the web for "${payload.displayText.slice(0, 60)}"`,
					status: "running",
				});
				const t0 = Date.now();
				try {
					const results = await searchWebLocal(
						payload.displayText,
						activeMode === "deep-research" ? 8 : 6,
					);
					const sources = results.map((r) => ({ title: r.title, url: r.url }));
					emitStep({
						id: searchStepId,
						kind: "search",
						label: `Searched ${results.length} web sources`,
						status: "done",
						sources,
						durationMs: Date.now() - t0,
					});
					if (results.length > 0) {
						const lines = results.map(
							(r, i) =>
								`[${i + 1}] ${r.title} — ${r.url}${r.published ? ` (${r.published})` : ""}\nSnippet: ${r.snippet}`,
						);
						if (activeMode === "deep-research") {
							const fetchStepId = `pre-fetch-${randomUUID().slice(0, 8)}`;
							emitStep({
								id: fetchStepId,
								kind: "fetch",
								label: "Reading top sources in depth",
								status: "running",
							});
							const ft0 = Date.now();
							const topPages = await Promise.allSettled(
								results.slice(0, 2).map((r) =>
									executeDesktopTool(
										"fetch_webpage",
										JSON.stringify({ url: r.url }),
										{ db, conversationId: conv.id },
									),
								),
							);
							const extraTexts: string[] = [];
							for (const res of topPages) {
								if (res.status === "fulfilled") {
									try {
										const parsed = JSON.parse(res.value.resultJson) as {
											url?: string;
											text?: string;
										};
										if (parsed.text) {
											extraTexts.push(
												`Full excerpt (${parsed.url}):\n${parsed.text.slice(0, 3200)}`,
											);
										}
									} catch {
										// ignore
									}
								}
							}
							emitStep({
								id: fetchStepId,
								kind: "fetch",
								label: `Read ${extraTexts.length} full pages`,
								status: "done",
								sources: sources.slice(0, 2),
								durationMs: Date.now() - ft0,
							});
							if (extraTexts.length > 0) {
								lines.push(...extraTexts);
							}
						}
						searchContextAddon = `Live Web Search Results:\n${lines.join("\n\n")}`;
					}
				} catch {
					emitStep({
						id: searchStepId,
						kind: "search",
						label: "Web search unavailable offline",
						status: "error",
					});
				}
			}

			if (searchContextAddon && historyRows.length > 0) {
				const last = historyRows[historyRows.length - 1];
				if (last && last.id === payload.userMessageId && last.blocks[0]?.type === "text") {
					last.blocks = [
						{
							type: "text",
							text: `${searchContextAddon}\n\n${last.blocks[0].text}`,
						},
					];
				}
			}

			const { brainSection, crossChatSection } = assistantPrefs.memoryEnabled
				? buildBrainPromptSnapshot(db, payload.displayText, conv.id)
				: { brainSection: null, crossChatSection: null };

			// Unified Second Brain: only fall back to legacy `memories` rows if Main Brain
			// is empty and the user explicitly referenced past context.
			const legacyMemories =
				!brainSection && includeCrossChat ? db.listMemories() : [];
			const memoryPrefix =
				legacyMemories.length > 0
					? "User memories:\n" +
						legacyMemories
							.slice(0, 10)
							.map((m) => `- [${m.subject}] ${m.content}`)
							.join("\n")
					: null;

			const assembled = assembleContext({
				conversation: conv as unknown as Conversation,
				projectInstructions: [
					project?.instructions,
					brainSection,
					crossChatSection,
					projectFilesSection,
					ragSection,
					memoryPrefix,
				]
					.filter(Boolean)
					.join("\n\n") || null,
				messages: historyRows,
				settings: {
					...(settings as unknown as Settings),
					// Avoid injecting customInstructions twice — buildInteractionSystemPrompt appends them with priority
					customInstructions: null,
				},
				budgetTokens: budget,
			});

			const buildDesktopGuidance = (
				runProviderId: string,
				runModelId: string,
				runDisplayName: string,
				runContextWindow: number,
				runBudget: number,
			): string =>
				buildInteractionSystemPrompt({
					prefs: assistantPrefs,
					plan: intentPlan,
					customInstructions: settings.customInstructions,
					runProviderId,
					runModelId,
					runDisplayName,
					runContextWindow,
					runBudget,
					theme: settings.theme ?? "dark",
					composerMode: activeMode,
					projectName: project?.name ?? null,
					projectDescription: project?.description ?? null,
				});

			const imageAttachments = (payload.attachments ?? []).filter(
				(a) => a.kind === "image" && Boolean(a.previewUrl),
			);

			let activeProviderId = conv.providerId;
			let activeModelId = conv.modelId;
			let activeProfile = modelProfile;

			const blacklist = settings.blacklistedModels ?? [];
			const autoSwitchTimeoutSec = settings.autoSwitchTimeoutSec ?? 10;
			const autoRouterEnabled =
				(settings.autoRouterEnabled ?? true) && autoSwitchTimeoutSec > 0;

			const preferredFallbackOrder = [
				"google/gemma-4-31b-it:free",
				"meta-llama/llama-3.3-70b-instruct:free",
				"z-ai/glm-5.3:free",
				"gemini-2.5-flash",
				"llama-3.3-70b-versatile",
				"openrouter/free",
			];
			const freeFallbacks = catalog.models
				.filter(
					(m) =>
						m.enabled &&
						m.isFree &&
						!isModelBlacklisted(blacklist, m.providerId, m.id) &&
						!(m.providerId === conv.providerId && m.id === conv.modelId) &&
						(imageAttachments.length === 0 || m.capabilities.vision || m.id === "openrouter/free"),
				)
				.sort((a, b) => {
					const ca = isCoolingDown(a.providerId, a.id) ? 1 : 0;
					const cb = isCoolingDown(b.providerId, b.id) ? 1 : 0;
					if (ca !== cb) return ca - cb;
					const ia = preferredFallbackOrder.indexOf(a.id);
					const ib = preferredFallbackOrder.indexOf(b.id);
					if (ia !== -1 || ib !== -1) {
						return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
					}
					// Prefer trying a different provider pool when failing over
					if (a.providerId !== conv.providerId && b.providerId === conv.providerId) return -1;
					if (a.providerId === conv.providerId && b.providerId !== conv.providerId) return 1;
					return 0;
				});

			const activeIsBlocked = isModelBlacklisted(
				blacklist,
				activeProviderId,
				activeModelId,
			);

			// If saved model is outdated, missing, disabled, or blacklisted, auto-switch ONLY when Auto-router is enabled
			if (!activeProfile || !activeProfile.enabled || activeIsBlocked) {
				if (autoRouterEnabled && freeFallbacks.length > 0) {
					const replacement = freeFallbacks.shift()!;
					const prevLabel = activeModelId;
					activeProviderId = replacement.providerId;
					activeModelId = replacement.id;
					activeProfile = replacement;
					db.updateConversation(conv.id, {
						providerId: activeProviderId,
						modelId: activeModelId,
					});
					event.sender.send("chat:event", {
						conversationId: conv.id,
						type: "model-switched",
						providerId: activeProviderId,
						modelId: activeModelId,
						displayName: replacement.displayName,
					});
					emitStep({
						id: "preflight-model-sync",
						kind: "thinking",
						label: `${activeIsBlocked ? "Skipped blocked model" : "Updated unavailable model"} ${prevLabel} → ${replacement.displayName}`,
						status: "done",
					});
				} else {
					event.sender.send("chat:event", {
						conversationId: conv.id,
						type: "error",
						code: "provider_error",
						message: activeIsBlocked
							? `Model "${activeModelId}" is blacklisted${!autoRouterEnabled ? " and Auto-router is off" : " and no other free fallback model is available"}. Unblock a model or select another one.`
							: `Model "${activeModelId}" is unavailable${!autoRouterEnabled ? " and Auto-router is off" : ""}. Choose another model or turn Auto-router on.`,
					});
					event.sender.send("chat:event", {
						conversationId: conv.id,
						type: "done",
						modelId: activeModelId,
					});
					return;
				}
			}

			const supportsVision =
				Boolean(activeProfile?.capabilities?.vision) ||
				activeProviderId === "openrouter" ||
				activeProviderId === "gemini";

			const mappedHistory: ChatMessageInput[] = assembled.messages.map((m, idx) => {
				const role =
					m.role === "assistant"
						? ("assistant" as const)
						: ("user" as const);
				if (
					idx === assembled.messages.length - 1 &&
					role === "user" &&
					imageAttachments.length > 0 &&
					supportsVision
				) {
					return {
						role,
						content: [
							{ type: "text", text: m.content },
							...imageAttachments.map((img) => ({
								type: "image_url" as const,
								image_url: { url: img.previewUrl! },
							})),
						],
					};
				}
				return { role, content: m.content };
			});

			let fallbackIdx = 0;

			const controller = new AbortController();
			activeStreams.get(conv.id)?.abort();
			activeStreams.set(conv.id, controller);

			const activeCtxWindow =
				activeProfile?.contextWindow ??
				(activeProviderId === "opencode" ? 128000 : contextWindow);
			const activeBudget = budgetTokensForContextWindow(activeCtxWindow);
			const initialSystemGuidance = buildDesktopGuidance(
				activeProviderId,
				activeModelId,
				activeProfile?.displayName ?? activeModelId,
				activeCtxWindow,
				activeBudget,
			);

			let accumulatedBody = "";
			let accumulatedReasoning = "";
			const stepLog: string[] = [];
			let latestUsage: Record<string, unknown> | null = null;
			const loopMessages: ChatMessageInput[] = [
				{
					role: "system",
					content: `${assembled.system}\n\n${initialSystemGuidance}`,
				},
				...mappedHistory,
			];

			try {
				let allowTools =
					activeProviderId !== "opencode" && !intentPlan.preferPlainProse;
				let allowReasoningParam = activeProviderId !== "opencode";
				const switchToNextFallback = (reason: string): boolean => {
					if (fallbackIdx >= freeFallbacks.length) return false;
					const nextModel = freeFallbacks[fallbackIdx++]!;
					const prevLabel = activeModelId;
					activeProviderId = nextModel.providerId;
					activeModelId = nextModel.id;
					activeProfile = nextModel;
					allowTools =
						activeProviderId !== "opencode" && !intentPlan.preferPlainProse;
					allowReasoningParam = activeProviderId !== "opencode";

					const nextGuidance = buildDesktopGuidance(
						nextModel.providerId,
						nextModel.id,
						nextModel.displayName,
						nextModel.contextWindow,
						budgetTokensForContextWindow(nextModel.contextWindow),
					);
					loopMessages[0] = {
						role: "system",
						content: `${assembled.system}\n\n${nextGuidance}`,
					};
					db.updateConversation(conv.id, {
						providerId: activeProviderId,
						modelId: activeModelId,
					});
					event.sender.send("chat:event", {
						conversationId: conv.id,
						type: "model-switched",
						providerId: activeProviderId,
						modelId: activeModelId,
						displayName: nextModel.displayName,
					});
					emitStep({
						id: `failover-${fallbackIdx}`,
						kind: "thinking",
						label: `Switched from ${prevLabel} → ${nextModel.displayName} (${reason})`,
						status: "done",
					});
					stepLog.push(
						`• Auto-switched from ${prevLabel} to ${nextModel.displayName} (${reason})`,
					);
					return true;
				};

				const canAutoSwitch = autoRouterEnabled && autoSwitchTimeoutSec > 0;
				const MAX_SAME_MODEL_RETRIES = 4;
				const RETRY_BACKOFF_MS = [1500, 2500, 4000, 6000] as const;

				const waitWithSignal = (
					ms: number,
					signal: AbortSignal,
				): Promise<boolean> => {
					if (ms <= 0) return Promise.resolve(!signal.aborted);
					if (signal.aborted) return Promise.resolve(false);
					return new Promise((resolve) => {
						const onAbort = () => {
							clearTimeout(t);
							resolve(false);
						};
						const t = setTimeout(() => {
							signal.removeEventListener("abort", onAbort);
							resolve(true);
						}, ms);
						signal.addEventListener("abort", onAbort, { once: true });
					});
				};

				const waitWithCountdown = async (
					ms: number,
					stepId: string,
					formatLabel: (secsLeft: number) => string,
					doneLabel: string,
				): Promise<boolean> => {
					const endAt = Date.now() + Math.max(0, ms);
					while (!controller.signal.aborted) {
						const rem = endAt - Date.now();
						if (rem <= 0) break;
						const secsLeft = Math.max(1, Math.ceil(rem / 1000));
						emitStep({
							id: stepId,
							kind: "thinking",
							label: formatLabel(secsLeft),
							status: "running",
						});
						const ok = await waitWithSignal(Math.min(1000, rem), controller.signal);
						if (!ok) {
							emitStep({
								id: stepId,
								kind: "thinking",
								label: "Cancelled",
								status: "done",
							});
							return false;
						}
					}
					emitStep({
						id: stepId,
						kind: "thinking",
						label: doneLabel,
						status: "done",
					});
					return !controller.signal.aborted;
				};

				let attemptDeadline = 0;
				let sameModelRetries = 0;
				let synthesisAttemptsOnModel = 0;
				let synthesisNudgeAdded = false;
				let extraSynthesisRoundGranted = false;
				let totalToolCallsExecuted = 0;
				let maxRounds = 6;
				for (let round = 0; round < maxRounds; round++) {
					if (controller.signal.aborted) break;
					let roundToolCalls: Array<{
						id: string;
						name: string;
						arguments: string;
					}> = [];
					let roundHadOutput = false;
					let roundHadBody = false;
					let roundBody = "";
					let roundReasoning = "";
					let roundFinishReason: string | undefined;
					let runawayReasoning = false;
					let retryRound = false;
					let retrySameModelImmediate = false;
					let timedOut = false;
					let pendingSwitchReason: string | null = null;
					let pendingError: {
						code: string;
						message?: string;
						retryable?: boolean;
						retryAfterMs?: number;
						quotaExhausted?: boolean;
					} | null = null;
					let terminalErrorEmitted = false;

					const attemptCtrl = new AbortController();
					const onParentAbort = () => attemptCtrl.abort();
					controller.signal.addEventListener("abort", onParentAbort, { once: true });

					const trackFirstToken =
						!roundHadOutput &&
						!accumulatedBody &&
						!accumulatedReasoning &&
						canAutoSwitch;
					if (trackFirstToken && attemptDeadline === 0) {
						attemptDeadline = Date.now() + autoSwitchTimeoutSec * 1000;
					} else if (!trackFirstToken) {
						attemptDeadline = 0;
					}
					const deadline = trackFirstToken ? attemptDeadline : 0;

					const lastMsg = loopMessages[loopMessages.length - 1];
					const afterToolRound = lastMsg?.role === "tool";
					const isFinalToolSynthesisRound =
						(round >= maxRounds - 1 || totalToolCallsExecuted >= MAX_TOTAL_TOOL_CALLS || round >= 4) &&
						afterToolRound;
					const modelSupportsTools = activeProfile?.capabilities?.toolCalling !== false;
					const roundAllowTools =
						allowTools &&
						modelSupportsTools &&
						enabledTools.length > 0 &&
						totalToolCallsExecuted < MAX_TOTAL_TOOL_CALLS &&
						round < 4 &&
						!isFinalToolSynthesisRound;
					const desiredReasoningEffort =
						activeMode === "think" && !isFinalToolSynthesisRound
							? ("high" as const)
							: ("none" as const);
					const roundReasoningCharLimit =
						activeMode === "think"
							? MAX_ROUND_REASONING_CHARS
							: MAX_THINK_OFF_REASONING_CHARS;

					const iter = streamDesktopChat(keyStore, activeProviderId, {
						modelId: activeModelId,
						messages: loopMessages,
						...(roundAllowTools ? { tools: enabledTools } : {}),
						...(allowReasoningParam
							? { reasoningEffort: desiredReasoningEffort }
							: {}),
						signal: attemptCtrl.signal,
					})[Symbol.asyncIterator]();

					const nextWithTimeout = async () => {
						if (!trackFirstToken || roundHadOutput) {
							return iter.next();
						}
						const remainingMs = Math.max(1, deadline - Date.now());
						let timerId: ReturnType<typeof setTimeout> | undefined;
						try {
							return await Promise.race([
								iter.next(),
								new Promise<{ value: undefined; done: true; __timedOut: true }>((resolve) => {
									timerId = setTimeout(() => {
										timedOut = true;
										attemptCtrl.abort();
										resolve({ value: undefined, done: true, __timedOut: true });
									}, remainingMs);
								}),
							]);
						} finally {
							if (timerId) clearTimeout(timerId);
						}
					};

					try {
						while (true) {
							const stepRes = await nextWithTimeout();
							if ("__timedOut" in stepRes && stepRes.__timedOut) {
								void iter.return?.().catch(() => undefined);
								break;
							}
							if (stepRes.done) break;
							const ev = stepRes.value;

							if (ev.type === "reasoning-delta") {
								roundHadOutput = true;
								roundReasoning += ev.text;
								accumulatedReasoning += ev.text;
								event.sender.send("chat:event", {
									conversationId: conv.id,
									type: "reasoning-delta",
									text: ev.text,
								});
								if (
									shouldAbortRunawayReasoning({
										roundReasoningChars: roundReasoning.length,
										roundHadBody,
										roundToolCallsCount: roundToolCalls.length,
										maxChars: roundReasoningCharLimit,
									})
								) {
									runawayReasoning = true;
									attemptCtrl.abort();
									void iter.return?.().catch(() => undefined);
									break;
								}
							} else if (ev.type === "text-delta") {
								roundHadOutput = true;
								roundHadBody = true;
								roundBody += ev.text;
								accumulatedBody += ev.text;
								event.sender.send("chat:event", {
									conversationId: conv.id,
									type: "text-delta",
									text: ev.text,
								});
							} else if (ev.type === "model-resolved" && ev.modelId) {
								if (
									isModelBlacklisted(blacklist, activeProviderId, ev.modelId) &&
									!roundHadOutput &&
									!accumulatedBody
								) {
									attemptCtrl.abort();
									void iter.return?.().catch(() => undefined);
									if (canAutoSwitch && fallbackIdx < freeFallbacks.length) {
										pendingSwitchReason = "resolved model was blacklisted";
										pendingError = {
											code: "provider_error",
											message: `Upstream model "${ev.modelId}" is blacklisted.`,
											retryable: false,
										};
									} else {
										event.sender.send("chat:event", {
											conversationId: conv.id,
											type: "error",
											code: "provider_error",
											message: `Upstream model "${ev.modelId}" is blacklisted${!canAutoSwitch ? " and Auto-router is off" : ""}. Choose another model.`,
										});
										terminalErrorEmitted = true;
									}
									break;
								}
								if (ev.modelId !== activeModelId) {
									activeModelId = ev.modelId;
									db.updateConversation(conv.id, {
										providerId: activeProviderId,
										modelId: activeModelId,
									});
									event.sender.send("chat:event", {
										conversationId: conv.id,
										type: "model-switched",
										providerId: activeProviderId,
										modelId: activeModelId,
									});
								}
							} else if (ev.type === "step") {
								emitStep(ev.step);
							} else if (ev.type === "tool-calls") {
								roundHadOutput = true;
								roundToolCalls = ev.calls;
							} else if (ev.type === "usage") {
								latestUsage = ev.usage as Record<string, unknown>;
								event.sender.send("chat:event", {
									conversationId: conv.id,
									type: "usage",
									usage: latestUsage,
								});
							} else if (ev.type === "done") {
								roundFinishReason = ev.finishReason;
							} else if (ev.type === "error") {
								if (
									(allowTools || allowReasoningParam) &&
									!roundHadOutput &&
									ev.code === "provider_error" &&
									!ev.quotaExhausted
								) {
									if (allowReasoningParam) {
										allowReasoningParam = false;
									} else {
										allowTools = false;
									}
									retrySameModelImmediate = true;
									break;
								}
								if (!roundHadOutput && !accumulatedBody) {
									pendingSwitchReason = ev.quotaExhausted
										? "quota exhausted"
										: ev.code === "rate_limited"
											? "rate limited"
											: ev.message?.slice(0, 60) || "provider error";
									pendingError = {
										code: ev.code,
										message: ev.message,
										retryable: ev.retryable,
										retryAfterMs: ev.retryAfterMs,
										quotaExhausted: ev.quotaExhausted,
									};
									if (ev.quotaExhausted) {
										markCooldown(activeProviderId, activeModelId, 10 * 60_000, true);
									} else if (ev.code === "rate_limited") {
										markCooldown(
											activeProviderId,
											activeModelId,
											Math.max(45_000, ev.retryAfterMs ?? 0),
										);
									}
									break;
								}
								event.sender.send("chat:event", {
									conversationId: conv.id,
									type: "error",
									code: ev.code,
									message: ev.message,
								});
								terminalErrorEmitted = true;
								break;
							}
						}
					} catch (streamErr) {
						if (
							!controller.signal.aborted &&
							!timedOut &&
							!roundHadOutput &&
							!accumulatedBody &&
							!accumulatedReasoning
						) {
							pendingSwitchReason =
								streamErr instanceof Error
									? streamErr.message.slice(0, 60)
									: "stream error";
							pendingError = {
								code: "provider_error",
								message:
									streamErr instanceof Error
										? streamErr.message
										: "Stream failed",
								retryable: true,
							};
						} else if ((!timedOut && !runawayReasoning) || controller.signal.aborted) {
							throw streamErr;
						}
					} finally {
						controller.signal.removeEventListener("abort", onParentAbort);
					}

					if (terminalErrorEmitted) {
						break;
					}
					if (retrySameModelImmediate) {
						maxRounds++;
						continue;
					}

					const noOutputYet =
						!controller.signal.aborted &&
						!roundHadOutput &&
						!accumulatedBody &&
						!accumulatedReasoning &&
						roundToolCalls.length === 0;

					if (noOutputYet) {
						// 1) Transient rate limit / 5xx / empty stream: retry the SAME model
						// up to 4 times with an increasing backoff countdown before switching.
						const shouldRetrySameModel =
							!timedOut &&
							!pendingError?.quotaExhausted &&
							pendingError?.retryable !== false &&
							sameModelRetries < MAX_SAME_MODEL_RETRIES;

						if (shouldRetrySameModel) {
							const retryIdx = sameModelRetries++;
							const baseDelay =
								RETRY_BACKOFF_MS[retryIdx] ?? RETRY_BACKOFF_MS[RETRY_BACKOFF_MS.length - 1]!;
							const jitterMs = Math.floor(Math.random() * 350);
							const waitMs = Math.max(
								baseDelay + jitterMs,
								pendingError?.retryAfterMs ?? 0,
							);
							const reasonLabel = pendingSwitchReason ?? "empty response";
							const modelLabel = activeProfile?.displayName ?? activeModelId;
							const ok = await waitWithCountdown(
								waitMs,
								`retry-wait-${round}`,
								(secsLeft) =>
									`${reasonLabel === "rate limited" ? "Rate limited" : "Retrying"} (${modelLabel}) — next try in ${secsLeft}s (${retryIdx + 1}/${MAX_SAME_MODEL_RETRIES})…`,
								`Retried ${modelLabel} (${retryIdx + 1}/${MAX_SAME_MODEL_RETRIES})`,
							);
							if (ok) {
								maxRounds++;
								retryRound = true;
							}
						} else if (canAutoSwitch && fallbackIdx < freeFallbacks.length) {
							// 2) Only switch AFTER retries are exhausted (or stall/non-retryable)
							// AND never switch before attemptDeadline!
							const remainingMs =
								deadline > 0 ? Math.max(0, deadline - Date.now()) : 0;
							if (remainingMs > 0 && !timedOut) {
								const reasonLabel = pendingSwitchReason ?? "empty response";
								await waitWithCountdown(
									remainingMs,
									`autoswitch-wait-${round}`,
									(secsLeft) =>
										`Waiting ${secsLeft}s before auto-switch (${reasonLabel})…`,
									`Timer reached — switching model`,
								);
							}
							if (
								!controller.signal.aborted &&
								switchToNextFallback(
									pendingSwitchReason ??
										(timedOut
											? `no response in ${autoSwitchTimeoutSec}s`
											: "empty response"),
								)
							) {
								attemptDeadline = 0;
								sameModelRetries = 0;
								retryRound = true;
							}
						} else if (!controller.signal.aborted) {
							event.sender.send("chat:event", {
								conversationId: conv.id,
								type: "error",
								code: pendingError?.code ?? "provider_error",
								message:
									pendingError?.message ??
									(canAutoSwitch
										? `Model did not respond within ${autoSwitchTimeoutSec}s and no fallback model is left.`
										: `Model "${activeModelId}" failed to respond after ${sameModelRetries} retries (Auto-router is off).`),
							});
							terminalErrorEmitted = true;
						}
					}

					if (!retryRound && (!noOutputYet || afterToolRound) && !terminalErrorEmitted) {
						const recovery = decideEmptyBodyAction({
							aborted: controller.signal.aborted,
							terminalErrorEmitted,
							roundToolCallsCount: roundToolCalls.length,
							accumulatedBody,
							roundBody,
							afterToolRound,
							roundReasoning,
							finishReason: roundFinishReason,
							runawayReasoning,
							synthesisAttemptsOnModel,
							canAutoSwitch,
							hasMoreFallbacks: fallbackIdx < freeFallbacks.length,
						});
						if (recovery === "synthesize") {
							synthesisAttemptsOnModel++;
							allowTools = false;
							allowReasoningParam = false;
							if (!synthesisNudgeAdded) {
								loopMessages.push({
									role: "user",
									content: SYNTHESIS_NUDGE_TEXT,
								});
								synthesisNudgeAdded = true;
							}
							const synthLabel = runawayReasoning
								? "Reasoning loop paused — writing final answer…"
								: "Model finished thinking without answering — synthesizing final answer…";
							emitStep({
								id: `synth-${round}`,
								kind: "generating",
								label: synthLabel,
								status: "done",
							});
							stepLog.push(`• ${synthLabel}`);
							retryRound = true;
						} else if (recovery === "switch_model") {
							const reason = runawayReasoning
								? "stuck reasoning without answering"
								: "no final answer after reasoning";
							if (switchToNextFallback(reason)) {
								attemptDeadline = 0;
								sameModelRetries = 0;
								synthesisAttemptsOnModel = 0;
								retryRound = true;
							} else {
								event.sender.send("chat:event", {
									conversationId: conv.id,
									type: "error",
									code: "provider_error",
									message: `Model "${activeModelId}" only emitted reasoning text and produced no final answer.`,
								});
								terminalErrorEmitted = true;
							}
						} else if (recovery === "error") {
							event.sender.send("chat:event", {
								conversationId: conv.id,
								type: "error",
								code: "provider_error",
								message: `Model "${activeModelId}" only emitted reasoning text and produced no final answer${!canAutoSwitch ? " (Auto-router is off)" : ""}. Try another model or retry.`,
							});
							terminalErrorEmitted = true;
						}
					}

					if (retryRound) {
						maxRounds++;
						continue;
					}
					if (roundToolCalls.length === 0 || controller.signal.aborted) {
						break;
					}
					if (
						round === maxRounds - 1 &&
						!extraSynthesisRoundGranted &&
						maxRounds < HARD_MAX_TOOL_ROUNDS
					) {
						extraSynthesisRoundGranted = true;
						maxRounds++;
					}

					// Record assistant tool_calls turn and execute capped batch locally with live step UI
					loopMessages.push({
						role: "assistant",
						content: roundBody,
						tool_calls: roundToolCalls.map((c) => ({
							id: c.id,
							type: "function",
							function: { name: c.name, arguments: c.arguments },
						})),
					});

					let callsThisRound = 0;
					for (const call of roundToolCalls) {
						if (
							callsThisRound >= MAX_TOOL_CALLS_PER_ROUND ||
							totalToolCallsExecuted >= MAX_TOTAL_TOOL_CALLS
						) {
							loopMessages.push({
								role: "tool",
								tool_call_id: call.id,
								content: JSON.stringify({
									skipped: true,
									reason: "Per-turn tool limit reached. Synthesize the final answer now from the results gathered above.",
								}),
							});
							continue;
						}
						callsThisRound++;
						totalToolCallsExecuted++;
						let parsedLabel = call.name;
						let kind: StreamStep["kind"] = "tool";
						try {
							const a = JSON.parse(call.arguments || "{}") as Record<string, unknown>;
							if (call.name === "web_search") {
								kind = "search";
								parsedLabel = `Searching "${String(a.query ?? "").slice(0, 50)}"`;
							} else if (call.name === "search_images") {
								kind = "search";
								parsedLabel = `Searching images "${String(a.query ?? "").slice(0, 50)}"`;
							} else if (call.name === "fetch_webpage") {
								kind = "fetch";
								const host = new URL(String(a.url ?? "")).hostname;
								parsedLabel = `Reading ${host}`;
							} else if (call.name === "calculate") {
								parsedLabel = `Computing ${String(a.expression ?? "").slice(0, 40)}`;
							} else if (call.name === "run_python") {
								parsedLabel = "Running Python script";
							} else if (call.name === "save_memory") {
								parsedLabel = `Saving memory: ${String(a.subject ?? "")}`;
							}
						} catch {
							// keep fallback label
						}

						emitStep({
							id: call.id,
							kind,
							label: parsedLabel,
							status: "running",
						});

						const t0 = Date.now();
						const out = await executeDesktopTool(call.name, call.arguments, {
							db,
							conversationId: conv.id,
							projectId: conv.projectId,
						});
						const durationMs = Date.now() - t0;
						stepLog.push(`• ${out.summary}`);

						emitStep({
							id: call.id,
							kind,
							label: out.summary,
							status: "done",
							...(out.sources ? { sources: out.sources } : {}),
							durationMs,
						});
						if (call.name === "save_memory") {
							syncBrainToDisk(db, dataDir);
							mainWindow?.webContents.send("desktop:command", "brain-updated");
						}

						loopMessages.push({
							role: "tool",
							tool_call_id: call.id,
							content: truncateToolResultJson(out.resultJson),
						});
					}
				}
			} catch (err) {
				if (!controller.signal.aborted) {
					event.sender.send("chat:event", {
						conversationId: conv.id,
						type: "error",
						code: "provider_error",
						message: err instanceof Error ? err.message : "Stream failed",
					});
				}
			} finally {
				if (activeStreams.get(conv.id) === controller) {
					activeStreams.delete(conv.id);
				}
				let assistantMessageId: string | undefined;
				const thoughtParts: string[] = [];
				if (stepLog.length > 0) {
					thoughtParts.push(`Activity:\n${stepLog.join("\n")}`);
				}
				if (accumulatedReasoning.trim()) {
					thoughtParts.push(accumulatedReasoning.trim());
				}
				const persistedText =
					thoughtParts.length > 0
						? `<think>${thoughtParts.join("\n\n")}</think>\n\n${accumulatedBody}`
						: accumulatedBody;

				if (persistedText.trim().length > 0) {
					assistantMessageId = randomUUID();
					db.upsertMessage({
						id: assistantMessageId,
						conversationId: conv.id,
						role: "assistant",
						blocks: [{ type: "text", text: persistedText }],
						modelUsed: {
							providerId: activeProviderId,
							modelId: activeModelId,
						},
						usage: latestUsage,
					});
				}
				event.sender.send("chat:event", {
					conversationId: conv.id,
					type: "done",
					assistantMessageId,
					providerId: activeProviderId,
					modelId: activeModelId,
				});

				// Non-blocking background Second Brain extraction ("dreaming"), summary & disk sync
				if (
					assistantPrefs.memoryEnabled &&
					assistantPrefs.brainDreamingEnabled &&
					!controller.signal.aborted &&
					payload.displayText.trim() &&
					accumulatedBody.trim().length > 0
				) {
					void runPostTurnBrainDream({
						db,
						dataDir,
						keyStore,
						providerId: activeProviderId,
						modelId: activeModelId,
						conversationId: conv.id,
						userText: payload.displayText,
						assistantText: accumulatedBody,
						onUpdated: () => {
							mainWindow?.webContents.send("desktop:command", "brain-updated");
						},
					});
				}
			}
		},
	);

	ipcMain.handle("chat:stop", (_, conversationId: string) => {
		activeStreams.get(conversationId)?.abort();
	});

	ipcMain.handle(
		"chat:temp",
		async (
			_,
			payload: {
				providerId?: string | null;
				modelId?: string | null;
				mode?: string;
				messages: Array<{ role: "user" | "assistant"; content: string }>;
			},
		): Promise<{ text: string; providerId: string; modelId: string }> => {
			const settings = db.getSettings();
			const blacklist = settings.blacklistedModels ?? [];
			const catalog = await listDesktopCatalog(
				keyStore,
				settings.paidModelsEnabled,
			);
			const requested = catalog.models.find(
				(m) =>
					m.enabled &&
					m.providerId === payload.providerId &&
					m.id === payload.modelId &&
					!isModelBlacklisted(blacklist, m.providerId, m.id),
			);
			const candidates = [
				...(requested ? [requested] : []),
				...catalog.models.filter(
					(m) =>
						m.enabled &&
						m.isFree &&
						!isModelBlacklisted(blacklist, m.providerId, m.id) &&
						!(requested && m.providerId === requested.providerId && m.id === requested.id),
				),
			].slice(0, 3);

			if (candidates.length === 0) {
				throw new Error("No enabled model configured. Add an API key or connect OpenCode.");
			}

			const wantThink = payload.mode === "think";
			const wireMsgs: ChatMessageInput[] = [
				{
					role: "system",
					content:
						"You are OpenGPT in Temporary Incognito mode. Nothing from this chat is saved to history or Second Brain. Answer clearly and directly.",
				},
				...payload.messages.slice(-16).map((m) => ({
					role: m.role,
					content: m.content,
				})),
			];

			let lastErr = "No response received from model.";
			for (const model of candidates) {
				const ctrl = new AbortController();
				const timer = setTimeout(() => ctrl.abort(), 35_000);
				let reply = "";
				let errMsg: string | null = null;
				try {
					for await (const ev of streamDesktopChat(keyStore, model.providerId, {
						modelId: model.id,
						messages: wireMsgs,
						...(model.providerId !== "opencode"
							? { reasoningEffort: wantThink ? ("high" as const) : ("none" as const) }
							: {}),
						signal: ctrl.signal,
					})) {
						if (ev.type === "text-delta") reply += ev.text;
						else if (ev.type === "error") errMsg = ev.message;
					}
				} catch (err) {
					errMsg = err instanceof Error ? err.message : "Request failed.";
				} finally {
					clearTimeout(timer);
				}
				if (reply.trim()) {
					return {
						text: reply.trim(),
						providerId: model.providerId,
						modelId: model.id,
					};
				}
				if (errMsg) lastErr = errMsg;
			}
			throw new Error(lastErr);
		},
	);

	ipcMain.handle(
		"files:parse",
		async (_, payload: { name: string; mimeType: string; base64: string }) => {
			const buf = Buffer.from(payload.base64, "base64");
			return parseAttachmentBuffer(
				payload.name,
				payload.mimeType,
				buf,
				join(dataDir, "attachments"),
			);
		},
	);

	ipcMain.handle(
		"files:readPreview",
		async (
			_,
			payload: { fileId?: string; localPath?: string; mimeType?: string },
		) => {
			if (payload.fileId) {
				const pf = db.getProjectFile(payload.fileId);
				if (pf) {
					let imageDataUrl: string | undefined;
					if (pf.kind === "image" && existsSync(pf.storagePath)) {
						try {
							const b64 = readFileSync(pf.storagePath).toString("base64");
							imageDataUrl = `data:${pf.mimeType || "image/png"};base64,${b64}`;
						} catch {
							// ignore
						}
					}
					return { text: pf.extractedText, imageDataUrl };
				}
			}
			if (payload.localPath && existsSync(payload.localPath)) {
				const txtSidecar = `${payload.localPath}.extracted.txt`;
				if (existsSync(txtSidecar)) {
					return { text: readFileSync(txtSidecar, "utf8") };
				}
				const mime = payload.mimeType ?? "";
				if (mime.startsWith("image/")) {
					const b64 = readFileSync(payload.localPath).toString("base64");
					return { text: "", imageDataUrl: `data:${mime};base64,${b64}` };
				}
				const parsed = await parseAttachmentBuffer(
					basename(payload.localPath),
					mime || "application/octet-stream",
					readFileSync(payload.localPath),
				);
				return { text: parsed.text };
			}
			return { text: "" };
		},
	);

	ipcMain.handle("files:saveDialog", async (_, defaultName: string, content: string) => {
		const res = await dialog.showSaveDialog({
			defaultPath: defaultName,
		});
		if (res.canceled || !res.filePath) return { saved: false };
		writeFileSync(res.filePath, content, "utf8");
		return { saved: true, path: res.filePath };
	});

	ipcMain.handle("search:web", (_, query: string) => searchWebLocal(query));

	ipcMain.handle("data:export", () => db.exportAll());
	ipcMain.handle("data:import", (_, bundle) => db.importBundle(bundle));
	ipcMain.handle("data:wipe", () => {
		db.wipeAll();
		return { ok: true };
	});

	// Local Speech (Handy Whisper STT + Kokoro TTS)
	ipcMain.handle("speech:status", () => getSpeechStatus());
	ipcMain.handle(
		"speech:transcribe",
		(_, payload: { pcmFloat32Base64?: string; wavBase64?: string }) =>
			transcribeSpeech(payload),
	);
	ipcMain.handle(
		"speech:tts",
		(_, payload: { text: string; voice?: string; speed?: number }) =>
			synthesizeSpeech(payload),
	);
}

app.on("second-instance", () => {
	focusOrCreateWindow();
});

app.whenReady().then(() => {
	const legacyDir = join(app.getPath("appData"), "himal-ai");
	dataDir =
		process.env.HIMAL_DATA_DIR ||
		(existsSync(legacyDir) ? legacyDir : app.getPath("userData"));
	db = new LocalDatabase(dataDir);
	keyStore = new LocalProviderKeyStore(dataDir);
	db.backfillChatRag();
	syncBrainToDisk(db, dataDir);
	initSpeechManager(dataDir);

	session.defaultSession.setPermissionRequestHandler(
		(_webContents, permission, callback) => {
			callback(permission === "media" || permission === "clipboard-read");
		},
	);

	registerIpc();
	createMainWindow();
	createTray();
	setTimeout(() => void prewarmSpeech(), 1500);

	try {
		globalShortcut.register("Alt+Space", () => {
			const win = focusOrCreateWindow();
			win.webContents.send("desktop:command", "focus-composer");
		});
	} catch {
		// Global hotkey optional if OS/another app reserves Alt+Space
	}

	app.on("activate", () => {
		if (BrowserWindow.getAllWindows().length === 0) {
			mainWindow = createMainWindow();
		}
	});
});

app.on("will-quit", () => {
	globalShortcut.unregisterAll();
	shutdownSpeechWorker();
	shutdownOpencodeServer();
});

app.on("window-all-closed", () => {
	if (process.platform !== "darwin") {
		app.quit();
	}
});
