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
import { OPENUI_OFFICIAL_SYSTEM_PROMPT } from "../src/lib/openui-official-prompt";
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
	syncBrainToDisk,
} from "./brain";
import { isModelBlacklisted, LocalDatabase } from "./db";
import { parseAttachmentBuffer } from "./files";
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
import { searchWebLocal } from "./search";
import {
	getSpeechStatus,
	initSpeechManager,
	prewarmSpeech,
	shutdownSpeechWorker,
	synthesizeSpeech,
	transcribeSpeech,
} from "./speech";
import { DESKTOP_TOOLS, executeDesktopTool } from "./tools";

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let db: LocalDatabase;
let keyStore: LocalProviderKeyStore;
let dataDir: string;
const activeStreams = new Map<string, AbortController>();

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
	ipcMain.handle("conversations:delete", (_, id) => db.deleteConversation(id));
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
			const project = conv.projectId ? db.getProject(conv.projectId) : null;
			const projectFiles = conv.projectId ? db.listProjectFiles(conv.projectId) : [];
			const memories = db.listMemories();
			const memoryPrefix =
				memories.length > 0
					? "User memories:\n" +
						memories
							.slice(0, 14)
							.map((m) => `- [${m.subject}] ${m.content}`)
							.join("\n")
					: null;

			const ragHits = db.searchRag(payload.displayText, {
				projectId: conv.projectId,
				conversationId: conv.id,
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
			const activeMode = payload.mode ?? "default";
			if (activeMode === "search" || activeMode === "deep-research") {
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

			const { brainSection, crossChatSection } = buildBrainPromptSnapshot(
				db,
				payload.displayText,
				conv.id,
			);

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
				settings: settings as unknown as Settings,
				budgetTokens: budget,
			});

			const officialOpenUiSpec = OPENUI_OFFICIAL_SYSTEM_PROMPT.replace(
				/^[^\n]+\n/,
				"## OpenUI Lang Component Reference (`thesysdev/openui`)\nNOTE: Do NOT put your entire reply inside one giant OpenUI block unless building a dedicated full-screen dashboard. Prefer clean Markdown prose interleaved with MULTIPLE small, focused ` ```openui ` blocks (plus ` ```checklist ` / ` ```quiz ` widgets) where each ` ```openui ` block defines `root = Card([...])` per these component rules:\n",
			);

			const buildDesktopGuidance = (
				runProviderId: string,
				runModelId: string,
				runDisplayName: string,
				runContextWindow: number,
				runBudget: number,
			): string => {
				const resolvedTheme = settings.theme ?? "dark";
				const contrastDescription =
					resolvedTheme === "light"
						? "User app is in LIGHT mode: UI cards render on crisp elevated light surfaces with varied colorful accents (sky, emerald, violet, cyan, amber)."
						: `User app is in ${resolvedTheme.toUpperCase()} (dark) mode: UI cards render harmoniously on elevated slate-graphite surfaces with varied multi-color accents (sky, emerald, violet, cyan, amber).`;

				const modelIdentityLine =
					runModelId === "openrouter/free"
						? `- Active Endpoint: OpenRouter Auto-Free router (${runModelId}) · Context: ~${runContextWindow.toLocaleString()} tokens · Mode: ${activeMode}. IMPORTANT: You are dynamically routed; NEVER guess or claim to be a stale/different model name (like big-pickle or opencode). If asked what model you are, answer accurately for your true underlying weights.`
						: `- Active Model: ${runDisplayName} (${runProviderId}/${runModelId}) · Context Window: ~${runContextWindow.toLocaleString()} tokens · Mode: ${activeMode}. IMPORTANT: Identify yourself ONLY as ${runDisplayName} if asked — never claim an outdated or unrelated model name.`;

				const runtimeContextBlock = [
					"Runtime Environment & Full Context:",
					`- App: OpenGPT Desktop (Windows) · Conversational Second Brain Platform · Date/Time: ${new Date().toLocaleString()}`,
					modelIdentityLine,
					`- Visual Theme: ${contrastDescription}`,
					project ? `- Active Project: "${project.name}"${project.description ? ` — ${project.description}` : ""}` : null,
				]
					.filter(Boolean)
					.join("\n");

				const compactUiGuidance = [
					"ChatGPT-Web Free-Flow Bento & Hybrid UI Guidance:",
					"- You are **OpenGPT**, a personal ChatGPT-style conversational assistant & Second Brain — NOT an autonomous terminal coding agent. Match the user's languages, preferences, nested projects, and dated Brain decisions accurately. Never invent CLI/IDE tools (`question`, `bash`, `shell`, `read`, `write`, `edit`).",
					"- **Free-Flow Hybrid Layout (Dense, Multi-Column Bento + Mixed Natural Text):**",
					"  - NEVER stack giant full-width single-column cards or repeat one color (avoid red/rose unless it is a real error/warning). Pack rich information compactly!",
					"  - Mix crisp natural Markdown prose **before, between, and after** compact UI rows so text and UI flow together naturally.",
					"  - **1. Compact Multi-Size Bento Grids (` ```bento ` JSON):** Whenever presenting multiple facts, comparisons, KPIs, or side-by-side summaries, emit a ` ```bento ` JSON block (`{\"items\":[...]}`). It lays out cards on a 6-column grid (`span`: `2` = 1/3 row, `3` = 1/2 row, `4` = 2/3 row, `6` = full row) so 2 or 3 cards sit side-by-side naturally (`4+2`, `3+3`, `2+2+2`) with varied colors (`\"sky\"`, `\"emerald\"`, `\"violet\"`, `\"cyan\"`, `\"amber\"`, `\"indigo\"`)!",
					"    Item fields: `{\"title\":\"...\",\"badge\":\"...\",\"value\":\"...\",\"delta\":\"...\",\"text\":\"...\",\"items\":[\"bullet\",{\"label\":\"Key\",\"value\":\"Val\"}],\"tags\":[\"...\"],\"tone\":\"sky|emerald|violet|cyan|amber|indigo\",\"span\":2|3|4|6}`",
					"  - **2. Sized Modular OpenUI (` ```openui `):** For interactive widgets, charts, tables, forms, or steps, emit concise ` ```openui ` blocks and place 2 or 3 side-by-side in the same row using `// size: half` (1/2), `// size: third` (1/3), `// size: wide` (2/3), or `// size: full` alongside `// accent: sky | emerald | violet | amber`. Positional args ONLY (`Comp(a, b)`).",
					"  - **3. Interactive Study Checklists (` ```checklist ` JSON) & Quizzes (` ```quiz ` JSON):** Use `{\"title\":\"...\",\"accent\":\"emerald|sky|violet\",\"size\":\"half|full\",\"groups\":[{\"heading\":\"...\",\"items\":[{\"label\":\"...\",\"note\":\"...\"}]}]}` for checklists, and `{\"title\":\"...\",\"questions\":[{\"question\":\"...\",\"options\":[...],\"answerIndex\":1,\"explanation\":\"...\"}]}` for MCQs.",
					"- Use built-in tools (`web_search`, `fetch_webpage`, `search_documents`, `search_memories`, `save_memory`, `calculate`, `run_code`) whenever fresh lookup, uploaded PDFs/docs, or Second Brain recall helps.",
				].join("\n");

				return runBudget >= 20_000
					? `${runtimeContextBlock}\n\n${compactUiGuidance}\n\n${officialOpenUiSpec}`
					: `${runtimeContextBlock}\n\n${compactUiGuidance}`;
			};

			const imageAttachments = (payload.attachments ?? []).filter(
				(a) => a.kind === "image" && Boolean(a.previewUrl),
			);

			let activeProviderId = conv.providerId;
			let activeModelId = conv.modelId;
			let activeProfile = modelProfile;

			const blacklist = settings.blacklistedModels ?? [];
			const autoSwitchTimeoutSec = settings.autoSwitchTimeoutSec ?? 10;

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
					const ia = preferredFallbackOrder.indexOf(a.id);
					const ib = preferredFallbackOrder.indexOf(b.id);
					if (ia !== -1 || ib !== -1) {
						return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
					}
					return a.providerId === conv.providerId ? -1 : 1;
				})
				.slice(0, 6);

			const activeIsBlocked = isModelBlacklisted(
				blacklist,
				activeProviderId,
				activeModelId,
			);

			// If saved model is outdated, missing, disabled, or blacklisted, auto-switch BEFORE sending
			if (!activeProfile || !activeProfile.enabled || activeIsBlocked) {
				if (freeFallbacks.length > 0) {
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
				} else if (activeIsBlocked) {
					event.sender.send("chat:event", {
						conversationId: conv.id,
						type: "error",
						code: "provider_error",
						message: `Model "${activeModelId}" is blacklisted and no other free fallback model is available. Unblock a model or choose another one.`,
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
				let allowTools = activeProviderId !== "opencode";
				let allowReasoningParam =
					activeProviderId !== "opencode" &&
					(activeMode === "think" || Boolean(modelProfile?.capabilities?.reasoning));
				const switchToNextFallback = (reason: string): boolean => {
					if (fallbackIdx >= freeFallbacks.length) return false;
					const nextModel = freeFallbacks[fallbackIdx++]!;
					const prevLabel = activeModelId;
					activeProviderId = nextModel.providerId;
					activeModelId = nextModel.id;
					activeProfile = nextModel;
					allowTools = activeProviderId !== "opencode";
					allowReasoningParam =
						activeProviderId !== "opencode" &&
						Boolean(nextModel.capabilities.reasoning);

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

				const canAutoSwitch = autoSwitchTimeoutSec > 0;
				let maxRounds = 6;
				for (let round = 0; round < maxRounds; round++) {
					if (controller.signal.aborted) break;
					let roundToolCalls: Array<{
						id: string;
						name: string;
						arguments: string;
					}> = [];
					let roundHadOutput = false;
					let retryRound = false;
					let timedOut = false;

					const attemptCtrl = new AbortController();
					const onParentAbort = () => attemptCtrl.abort();
					controller.signal.addEventListener("abort", onParentAbort, { once: true });

					const trackFirstToken =
						!roundHadOutput &&
						!accumulatedBody &&
						!accumulatedReasoning &&
						canAutoSwitch;
					const deadline = trackFirstToken
						? Date.now() + autoSwitchTimeoutSec * 1000
						: 0;

					const iter = streamDesktopChat(keyStore, activeProviderId, {
						modelId: activeModelId,
						messages: loopMessages,
						...(allowTools ? { tools: DESKTOP_TOOLS } : {}),
						...(allowReasoningParam ? { reasoningEffort: "high" as const } : {}),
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
								accumulatedReasoning += ev.text;
								event.sender.send("chat:event", {
									conversationId: conv.id,
									type: "reasoning-delta",
									text: ev.text,
								});
							} else if (ev.type === "text-delta") {
								roundHadOutput = true;
								accumulatedBody += ev.text;
								event.sender.send("chat:event", {
									conversationId: conv.id,
									type: "text-delta",
									text: ev.text,
								});
							} else if (ev.type === "model-resolved" && ev.modelId) {
								if (
									canAutoSwitch &&
									isModelBlacklisted(blacklist, activeProviderId, ev.modelId) &&
									!roundHadOutput &&
									!accumulatedBody &&
									switchToNextFallback("resolved model was blacklisted")
								) {
									attemptCtrl.abort();
									void iter.return?.().catch(() => undefined);
									retryRound = true;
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
							} else if (ev.type === "error") {
								if (
									(allowTools || allowReasoningParam) &&
									!roundHadOutput &&
									ev.code === "provider_error"
								) {
									if (allowReasoningParam) {
										allowReasoningParam = false;
									} else {
										allowTools = false;
									}
									retryRound = true;
									break;
								}
								if (
									canAutoSwitch &&
									!roundHadOutput &&
									!accumulatedBody &&
									(ev.code === "rate_limited" || ev.code === "provider_error") &&
									switchToNextFallback("free fallback")
								) {
									retryRound = true;
									break;
								}
								event.sender.send("chat:event", {
									conversationId: conv.id,
									type: "error",
									code: ev.code,
									message: ev.message,
								});
							}
						}
					} catch (streamErr) {
						if (!timedOut || controller.signal.aborted) {
							throw streamErr;
						}
					} finally {
						controller.signal.removeEventListener("abort", onParentAbort);
					}

					if (
						!retryRound &&
						canAutoSwitch &&
						!controller.signal.aborted &&
						!roundHadOutput &&
						!accumulatedBody &&
						!accumulatedReasoning &&
						roundToolCalls.length === 0
					) {
						if (timedOut) {
							if (switchToNextFallback(`no response in ${autoSwitchTimeoutSec}s`)) {
								retryRound = true;
							} else {
								event.sender.send("chat:event", {
									conversationId: conv.id,
									type: "error",
									code: "provider_error",
									message: `Model did not respond within ${autoSwitchTimeoutSec}s and no fallback model is left. Try increasing the auto-switch timer or choosing another model.`,
								});
							}
						} else if (switchToNextFallback("empty response")) {
							retryRound = true;
						}
					}

					if (retryRound) {
						maxRounds++;
						continue;
					}
					if (roundToolCalls.length === 0 || controller.signal.aborted) {
						break;
					}

					// Record assistant tool_calls turn and execute each tool locally with live step UI
					loopMessages.push({
						role: "assistant",
						content: "",
						tool_calls: roundToolCalls.map((c) => ({
							id: c.id,
							type: "function",
							function: { name: c.name, arguments: c.arguments },
						})),
					});

					for (const call of roundToolCalls) {
						let parsedLabel = call.name;
						let kind: StreamStep["kind"] = "tool";
						try {
							const a = JSON.parse(call.arguments || "{}") as Record<string, unknown>;
							if (call.name === "web_search") {
								kind = "search";
								parsedLabel = `Searching "${String(a.query ?? "").slice(0, 50)}"`;
							} else if (call.name === "fetch_webpage") {
								kind = "fetch";
								const host = new URL(String(a.url ?? "")).hostname;
								parsedLabel = `Reading ${host}`;
							} else if (call.name === "calculate") {
								parsedLabel = `Computing ${String(a.expression ?? "").slice(0, 40)}`;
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
							content: out.resultJson,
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
				if (!controller.signal.aborted && payload.displayText.trim()) {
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
