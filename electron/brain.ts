import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type { ChatMessageInput, ToolDefinition } from "../src/lib/providers/types";
import type { BrainEntryType } from "../src/types/index";
import { isModelBlacklisted, type LocalDatabase } from "./db";
import {
	listDesktopCatalog,
	type LocalProviderKeyStore,
	streamDesktopChat,
} from "./providers";

export function getBrainDir(dataDir: string): string {
	return join(dataDir, "brain");
}

/**
 * Atomically mirror all nested Second Brain categories and entries into
 * `%APPDATA%\himal-ai\brain\` as human-readable Markdown trees + `brain.json`.
 */
export function syncBrainToDisk(db: LocalDatabase, dataDir: string): string {
	const rootDir = getBrainDir(dataDir);
	mkdirSync(rootDir, { recursive: true });

	const categories = db.listBrainCategories();
	const allEntries = db.listBrainEntries({ status: "all", limit: 1500 });
	const summaries = db.listConversationSummaries(30);

	writeFileSync(
		join(rootDir, "brain.json"),
		JSON.stringify(
			{
				updatedAt: new Date().toISOString(),
				categories,
				entries: allEntries,
				recentChatSummaries: summaries,
			},
			null,
			2,
		),
		"utf8",
	);

	const entriesByCat = new Map<string, typeof allEntries>();
	for (const e of allEntries) {
		const list = entriesByCat.get(e.categoryPath) ?? [];
		list.push(e);
		entriesByCat.set(e.categoryPath, list);
	}

	for (const cat of categories) {
		const relPath = cat.path.replace(/\//g, "/");
		const filePath = join(rootDir, ...relPath.split("/")) + ".md";
		mkdirSync(dirname(filePath), { recursive: true });

		const rows = entriesByCat.get(cat.path) ?? [];
		const active = rows.filter((r) => r.status === "active");
		const superseded = rows.filter((r) => r.status === "superseded");

		const lines: string[] = [
			`# ${cat.name}`,
			cat.description ? `> ${cat.description}` : "",
			`Path: \`${cat.path}\``,
			"",
			"## Active",
			...(active.length > 0
				? active.map(
						(a) =>
							`- **${a.title}** (${a.eventDate} ${a.eventTime}) [${a.entryType}]: ${a.content}`,
					)
				: ["- _(Empty)_"]),
		];

		if (superseded.length > 0) {
			lines.push(
				"",
				"## Superseded History (Auto-pruned after 3 revisions)",
				...superseded.map(
					(s) =>
						`- ~~${s.title}~~ (${s.eventDate} ${s.eventTime}): ${s.content}`,
				),
			);
		}

		writeFileSync(filePath, `${lines.filter((l) => l !== undefined).join("\n")}\n`, "utf8");
	}

	return rootDir;
}

export function isTemporaryBrainPath(categoryPath: string): boolean {
	const p = categoryPath.trim().toLowerCase();
	return p === "temporary" || p.startsWith("temporary/");
}

/**
 * Returns true only when the user's message actually references prior chats,
 * saved personal context, or ongoing projects — preventing random/standalone
 * questions from pulling unrelated past conversations into the prompt.
 */
export function shouldIncludeCrossChatRecall(userQuery: string): boolean {
	const q = userQuery.trim().toLowerCase();
	if (!q || q.length < 4) return false;
	return /\b(remember|earlier|last chat|previous chat|previous conversation|last time|before this|we discussed|we talked|you told me|i told you|continue from|follow up|what did i|my previous|about me|who am i|what do you know about|my brain|second brain|my memories|my notes|my project|my ongoing|my preferences|my favorite)\b/i.test(
		q,
	);
}

/**
 * Returns true for casual greetings, quick fact checks, or throwaway turns
 * that should NOT pollute the permanent Main Second Brain or cross-chat summaries.
 */
export function isLowImportanceTurn(userText: string): boolean {
	const clean = userText.trim();
	if (!clean || clean.length < 18) return true;
	if (/^(hi|hey|hello|yo|sup|ok|okay|thanks|thank you|cool|nice|gm|gn|bye|lol|haha|test)[!.? ]*$/i.test(clean)) {
		return true;
	}
	return false;
}

/**
 * Compact Second Brain + gated Cross-Chat Recall context block.
 * - Main Brain (durable important user facts) is injected compactly.
 * - Temporary Brain (`temporary/*`) is NEVER injected into unrelated new chats.
 * - Cross-chat summaries & `chat_message` RAG hits are ONLY included when the
 *   user actually asks about previous chats/personal context.
 */
export function isCoreProfileBrainPath(categoryPath: string): boolean {
	const p = categoryPath.trim().toLowerCase();
	return (
		p === "identity" ||
		p.startsWith("identity/") ||
		p === "language" ||
		p.startsWith("language/") ||
		p === "preferences" ||
		p.startsWith("preferences/") ||
		p === "food" ||
		p.startsWith("food/") ||
		p === "people" ||
		p.startsWith("people/")
	);
}

const MATCH_STOPWORDS = new Set([
	"that", "this", "with", "from", "have", "what", "when", "where", "which",
	"their", "there", "about", "would", "could", "should", "these", "those",
	"things", "thing", "major", "create", "make", "show", "tell", "give",
	"compare", "versus", "beautiful", "showcase", "everything", "using",
	"all", "like", "just", "very", "also", "some", "more", "most", "into",
]);

function entryMatchesQuery(
	entry: { title: string; content: string; categoryPath: string },
	userQuery: string,
): boolean {
	const words = Array.from(
		new Set(
			userQuery
				.toLowerCase()
				.replace(/[^\p{L}\p{N}\s]/gu, " ")
				.split(/\s+/)
				.filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !MATCH_STOPWORDS.has(w)),
		),
	);
	if (words.length === 0) return false;
	const hay = `${entry.title} ${entry.content}`.toLowerCase();
	const hits = words.filter((w) => hay.includes(w));
	return hits.length >= 2 || hits.some((w) => w.length >= 7);
}

export function buildBrainPromptSnapshot(
	db: LocalDatabase,
	userQuery: string,
	currentConversationId: string,
): { brainSection: string | null; crossChatSection: string | null } {
	const includeCrossChat = shouldIncludeCrossChatRecall(userQuery);
	const allActive = db.listBrainEntries({ status: "active", limit: 120 });
	// Keep Main Brain strictly separate from Temporary Brain (`temporary/*`) AND
	// only inject past `projects/*`, `decisions`, or `focus` entries when the
	// query actually mentions them or explicitly asks for prior context.
	const mainEntries = allActive.filter((e) => {
		if (isTemporaryBrainPath(e.categoryPath)) return false;
		if (includeCrossChat) return true;
		if (isCoreProfileBrainPath(e.categoryPath)) return true;
		return entryMatchesQuery(e, userQuery);
	});

	let brainSection: string | null = null;
	if (mainEntries.length > 0) {
		const grouped = new Map<string, typeof mainEntries>();
		for (const e of mainEntries) {
			const arr = grouped.get(e.categoryPath) ?? [];
			arr.push(e);
			grouped.set(e.categoryPath, arr);
		}

		const sections: string[] = [];
		let totalIncluded = 0;
		for (const [path, items] of grouped.entries()) {
			if (totalIncluded >= 30) break;
			const remaining = Math.max(1, 30 - totalIncluded);
			const top = items.slice(0, Math.min(6, remaining));
			totalIncluded += top.length;
			const lines = top.map(
				(it) =>
					`  - **${it.title}** (${it.eventDate}): ${it.content}`,
			);
			sections.push(`- **${path}**\n${lines.join("\n")}`);
		}
		brainSection = `User's Second Brain (Main — durable preferences & context only; use subtly when relevant, never force it into unrelated topics):\n${sections.join("\n")}`;
	}

	const crossParts: string[] = [];
	if (includeCrossChat) {
		const summaries = db
			.listConversationSummaries(8)
			.filter((s) => s.conversationId !== currentConversationId)
			.slice(0, 5);

		const chatRagHits = db
			.searchRag(userQuery, {
				sourceTypes: ["chat_message", "brain_entry"],
				limit: 5,
			})
			.filter((h) => h.conversationId !== currentConversationId);

		if (summaries.length > 0) {
			crossParts.push(
				"Recent Previous Chats (requested context):\n" +
					summaries
						.map((s) => {
							const dt = new Date(s.updatedAt).toISOString().slice(0, 10);
							return `- [${dt}] **${s.title}**: ${s.summary}`;
						})
						.join("\n"),
			);
		}
		if (chatRagHits.length > 0) {
			crossParts.push(
				"Relevant Past Chat & Brain Recall:\n" +
					chatRagHits
						.map((h, i) => `[Recall ${i + 1}: ${h.title}] ${h.content.slice(0, 320)}`)
						.join("\n\n"),
			);
		}
	}

	return {
		brainSection,
		crossChatSection: crossParts.length > 0 ? crossParts.join("\n\n") : null,
	};
}

export interface ExtractedBrainCandidate {
	categoryPath: string;
	categoryName?: string;
	topicKey?: string;
	title: string;
	content: string;
	entryType: BrainEntryType;
}

/** Fast zero-latency regex heuristics for explicit user disclosures. */
export function extractDeterministicBrainUpdates(
	userText: string,
): ExtractedBrainCandidate[] {
	const out: ExtractedBrainCandidate[] = [];
	const clean = userText.replace(/\s+/g, " ").trim();
	if (!clean || clean.length < 6 || clean.length > 1500) return out;

	const locMatch = clean.match(
		/\b(?:i live in|i am from|i'm from|my location is|based in)\s+([A-Z][a-zA-Z0-9 ,.-]{2,45})/i,
	);
	if (locMatch?.[1]) {
		out.push({
			categoryPath: "identity",
			topicKey: "identity.location",
			title: "Location",
			content: locMatch[1].replace(/[.,;!?]+$/, "").trim(),
			entryType: "fact",
		});
	}

	const dobMatch = clean.match(
		/\b(?:my (?:dob|date of birth|birthday) is|i was born on)\s+([a-zA-Z0-9,./ -]{4,30})/i,
	);
	if (dobMatch?.[1]) {
		out.push({
			categoryPath: "identity",
			topicKey: "identity.dob",
			title: "Date of Birth",
			content: dobMatch[1].replace(/[.,;!?]+$/, "").trim(),
			entryType: "fact",
		});
	}

	const langMatch = clean.match(
		/\b(?:i speak|my languages? (?:are|is)|native language is)\s+([a-zA-Z0-9, &/-]{3,60})/i,
	);
	if (langMatch?.[1]) {
		out.push({
			categoryPath: "language",
			topicKey: "language.spoken",
			title: "Spoken Languages",
			content: langMatch[1].replace(/[.,;!?]+$/, "").trim(),
			entryType: "pattern",
		});
	}

	const decMatch = clean.match(
		/\b(?:i decided to|we decided to|i'm switching to|i switched to|let's switch to|final decision:?)\s+([^.!?\n]{5,140})/i,
	);
	if (decMatch?.[1]) {
		const body = decMatch[1].trim();
		const words = body.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(/\s+/).slice(0, 3).join("_");
		out.push({
			categoryPath: "decisions",
			topicKey: `decisions.${words || "latest"}`,
			title: `Decision: ${body.slice(0, 42)}`,
			content: body,
			entryType: "decision",
		});
	}

	const foodMatch = clean.match(
		/\b(?:my favorite food is|i love eating|i like eating)\s+([^.!?\n]{2,80})/i,
	);
	if (foodMatch?.[1]) {
		out.push({
			categoryPath: "food",
			topicKey: "food.favorites",
			title: "Food Favorite",
			content: foodMatch[1].trim(),
			entryType: "like",
		});
	}

	return out;
}

function buildCompactTitle(userText: string): string {
	const cleaned = userText
		.replace(/\s+/g, " ")
		.replace(/^[\s.,!?-]+|[\s.,!?-]+$/g, "");
	if (!cleaned) return "New chat";
	return cleaned.length <= 46 ? cleaned : `${cleaned.slice(0, 43).trim()}...`;
}

const lastDreamLlmByProvider = new Map<string, number>();
const DREAM_LLM_COOLDOWN_MS = 90_000;

export async function runPostTurnBrainDream(opts: {
	db: LocalDatabase;
	dataDir: string;
	keyStore: LocalProviderKeyStore;
	providerId: string;
	modelId: string;
	conversationId: string;
	userText: string;
	assistantText: string;
	isTemporary?: boolean;
	onUpdated?: () => void;
}): Promise<void> {
	if (opts.isTemporary) return;

	const { db, dataDir, conversationId, userText, assistantText } = opts;
	let changed = false;

	// 1. Instant local pattern updates
	const deterministic = extractDeterministicBrainUpdates(userText);
	for (const item of deterministic) {
		db.upsertBrainEntry({
			...item,
			sourceConversationId: conversationId,
			sourceExcerpt: userText.slice(0, 180),
		});
		changed = true;
	}

	// 2. Refresh conversation title cleanly; only record cross-chat summary for substantive chats
	const conv = db.getConversation(conversationId);
	if (conv) {
		if (conv.title === "New chat" || conv.title === userText.trim().slice(0, 46)) {
			const cleanTitle = buildCompactTitle(userText);
			if (cleanTitle !== conv.title) {
				db.updateConversation(conversationId, { title: cleanTitle });
			}
		}
		if (!isLowImportanceTurn(userText) && deterministic.length > 0) {
			const cleanReply = assistantText
				.replace(/<think>[\s\S]*?<\/think>/gi, " ")
				.replace(/```[\s\S]*?```/g, "[UI/Code]")
				.replace(/\s+/g, " ")
				.trim()
				.slice(0, 180);
			db.upsertConversationSummary({
				conversationId,
				title: db.getConversation(conversationId)?.title ?? conv.title,
				summary: `Asked: ${userText.slice(0, 110).replace(/\s+/g, " ")}${cleanReply ? ` → Covered: ${cleanReply}` : ""}`,
			});
		}
	}

	// 3. Optional background LLM extraction (silent, non-blocking, strict timeout & quota guard).
	// Skip hidden LLM extraction on OpenCode and OpenRouter `:free` models so we never
	// double-hit strict free-tier rate limits right after the user's message.
	const isRateLimitedFreeTier =
		opts.providerId === "opencode" ||
		(opts.providerId === "openrouter" &&
			(opts.modelId === "openrouter/free" || opts.modelId.endsWith(":free")));
	const lastDreamTs = lastDreamLlmByProvider.get(opts.providerId) ?? 0;
	const dreamCooledDown = Date.now() - lastDreamTs >= DREAM_LLM_COOLDOWN_MS;
	if (
		!isRateLimitedFreeTier &&
		dreamCooledDown &&
		userText.trim().length >= 16 &&
		!/^(hi|hello|hey|ok|thanks|thank you)[!.]*$/i.test(userText.trim())
	) {
		lastDreamLlmByProvider.set(opts.providerId, Date.now());
		try {
			const existingActive = db
				.listBrainEntries({ status: "active", limit: 35 })
				.map((e) => `${e.categoryPath} | ${e.topicKey} | ${e.title}: ${e.content}`)
				.join("\n");

			const prompt = [
				"Extract ONLY high-importance durable personal facts, user language/tone patterns, strong likes/dislikes, active life/software/CS/hardware projects (use nested categoryPath like 'projects/software', 'projects/life', 'projects/hardware', 'food', 'identity', 'language', 'preferences/likes', 'preferences/dislikes', 'decisions'), or NEW/CHANGED decisions.",
				"DO NOT save random trivia, one-off fact checks, casual greetings, or temporary questions into Main Brain. If something is mildly useful only for the current chat, either omit it or put it in categoryPath='temporary'.",
				"CRITICAL: If an insight contradicts/updates an existing topic in the list below, reuse its exact `topicKey` so the old entry is superseded automatically!",
				"Return strict JSON only: {\"entries\":[{\"categoryPath\":\"...\",\"topicKey\":\"...\",\"title\":\"...\",\"content\":\"...\",\"entryType\":\"fact|preference|like|dislike|decision|focus|pattern\"}],\"chatSummary\":\"1-sentence summary\"}",
				existingActive ? `Existing active Brain:\n${existingActive}` : "",
				`User message: ${userText.slice(0, 1200)}`,
			]
				.filter(Boolean)
				.join("\n\n");

			let raw = "";
			const ctrl = new AbortController();
			const timer = setTimeout(() => ctrl.abort(), 8500);
			try {
				for await (const ev of streamDesktopChat(opts.keyStore, opts.providerId, {
					modelId: opts.modelId,
					temperature: 0.1,
					messages: [
						{
							role: "system",
							content: "You are a silent Second Brain JSON extractor. Output ONLY valid JSON, no markdown.",
						},
						{ role: "user", content: prompt },
					],
					signal: ctrl.signal,
				})) {
					if (ev.type === "text-delta") raw += ev.text;
				}
			} finally {
				clearTimeout(timer);
			}

			const jsonMatch = raw.match(/\{[\s\S]*\}/);
			if (jsonMatch) {
				const parsed = JSON.parse(jsonMatch[0]) as {
					entries?: Array<{
						categoryPath?: string;
						topicKey?: string;
						title?: string;
						content?: string;
						entryType?: BrainEntryType;
					}>;
					chatSummary?: string;
				};
				for (const item of parsed.entries ?? []) {
					if (!item.title?.trim() || !item.content?.trim() || !item.categoryPath?.trim()) {
						continue;
					}
					db.upsertBrainEntry({
						categoryPath: item.categoryPath,
						topicKey: item.topicKey,
						title: item.title,
						content: item.content,
						entryType: item.entryType ?? "fact",
						sourceConversationId: conversationId,
						sourceExcerpt: userText.slice(0, 180),
					});
					changed = true;
				}
				if (parsed.chatSummary?.trim() && conv) {
					db.upsertConversationSummary({
						conversationId,
						title: db.getConversation(conversationId)?.title ?? conv.title,
						summary: parsed.chatSummary.trim().slice(0, 220),
					});
				}
			}
		} catch {
			// Background extraction must never interrupt or fail user chat
		}
	}

	if (changed) {
		syncBrainToDisk(db, dataDir);
		opts.onUpdated?.();
	}
}

const BRAIN_MANAGER_TOOLS: ToolDefinition[] = [
	{
		type: "function",
		function: {
			name: "delete_brain_entries",
			description:
				"Permanently delete one or more Second Brain entries by their exact IDs (use to remove unwanted, junk, duplicate, or outdated items).",
			parameters: {
				type: "object",
				properties: {
					ids: {
						type: "array",
						items: { type: "string" },
						description: "Array of entry IDs to delete.",
					},
				},
				required: ["ids"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "upsert_brain_entry",
			description:
				"Create or update a Second Brain entry. Reuse an existing topicKey to update/supersede an existing topic cleanly.",
			parameters: {
				type: "object",
				properties: {
					categoryPath: { type: "string" },
					topicKey: { type: "string" },
					title: { type: "string" },
					content: { type: "string" },
					entryType: {
						type: "string",
						enum: ["fact", "preference", "like", "dislike", "decision", "focus", "pattern"],
					},
				},
				required: ["categoryPath", "title", "content"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "upsert_brain_category",
			description: "Create or update a Second Brain category or nested subcategory path (e.g. 'projects/ai').",
			parameters: {
				type: "object",
				properties: {
					path: { type: "string" },
					name: { type: "string" },
					description: { type: "string" },
				},
				required: ["path"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "delete_brain_category",
			description: "Delete a Second Brain category (and its entries) by category ID.",
			parameters: {
				type: "object",
				properties: {
					id: { type: "string" },
				},
				required: ["id"],
			},
		},
	},
];

function executeBrainToolCall(
	db: LocalDatabase,
	name: string,
	rawArgs: string,
	actionsApplied: string[],
): { ok: boolean; result: string } {
	try {
		const args = JSON.parse(rawArgs || "{}") as Record<string, unknown>;
		if (name === "delete_brain_entries") {
			const ids = Array.isArray(args.ids)
				? args.ids.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
				: [];
			let removed = 0;
			for (const id of ids) {
				db.deleteBrainEntry(id);
				removed++;
			}
			actionsApplied.push(`Deleted ${removed} ${removed === 1 ? "entry" : "entries"}`);
			return { ok: true, result: `Deleted ${removed} entries.` };
		}
		if (name === "upsert_brain_entry") {
			const categoryPath = String(args.categoryPath ?? "").trim();
			const title = String(args.title ?? "").trim();
			const content = String(args.content ?? "").trim();
			if (!categoryPath || !title || !content) {
				return { ok: false, result: "Missing categoryPath, title, or content." };
			}
			const created = db.upsertBrainEntry({
				categoryPath,
				topicKey: typeof args.topicKey === "string" ? args.topicKey : undefined,
				title,
				content,
				entryType: (args.entryType as BrainEntryType) || "fact",
			});
			actionsApplied.push(`Saved "${created.title}" in ${created.categoryPath}`);
			return { ok: true, result: `Saved entry ${created.id} (${created.title}).` };
		}
		if (name === "upsert_brain_category") {
			const catPath = String(args.path ?? "").trim();
			if (!catPath) return { ok: false, result: "Missing path." };
			const cat = db.ensureBrainCategoryPath(
				catPath,
				typeof args.name === "string" ? args.name : undefined,
				undefined,
				typeof args.description === "string" ? args.description : undefined,
			);
			actionsApplied.push(`Category "${cat.path}" ready`);
			return { ok: true, result: `Category ${cat.id} (${cat.path}) ready.` };
		}
		if (name === "delete_brain_category") {
			const id = String(args.id ?? "").trim();
			if (!id) return { ok: false, result: "Missing category id." };
			db.deleteBrainCategory(id);
			actionsApplied.push(`Deleted category ${id}`);
			return { ok: true, result: `Deleted category ${id}.` };
		}
		return { ok: false, result: `Unknown tool: ${name}` };
	} catch (err) {
		return {
			ok: false,
			result: err instanceof Error ? err.message : "Failed to parse tool args",
		};
	}
}

export async function runBrainManagerChat(opts: {
	db: LocalDatabase;
	dataDir: string;
	keyStore: LocalProviderKeyStore;
	providerId: string;
	modelId: string;
	messages: Array<{ role: "user" | "assistant"; content: string }>;
}): Promise<{
	reply: string;
	actionsApplied: string[];
	changed: boolean;
	usedModel?: { providerId: string; modelId: string };
}> {
	const { db, dataDir, keyStore, providerId, modelId, messages } = opts;

	const categories = db.listBrainCategories();
	const entries = db.listBrainEntries({ status: "all", limit: 300 });

	const catSummary = categories
		.map((c) => `- id=${c.id} | path=${c.path} | name=${c.name}`)
		.join("\n");
	const entrySummary = entries
		.map(
			(e) =>
				`- id=${e.id} | cat=${e.categoryPath} | type=${e.entryType} | status=${e.status} | topic=${e.topicKey} | date=${e.eventDate} | title="${e.title}" | content="${e.content}"`,
		)
		.join("\n");

	const systemPrompt = [
		"You are OpenGPT's Second Brain Manager — an intelligent personal memory curator.",
		"Help the user inspect, audit, organize, merge, add, or remove unwanted/duplicate/outdated entries in their Second Brain.",
		"When the user asks to delete, clean up, merge, or update entries, actually perform those edits using your tools (or if tools aren't supported, emit ONE ```brain-actions JSON block with {\"deleteIds\":[...],\"upsertEntries\":[...]}).",
		"Be concise, transparent about exactly which IDs/titles you kept, updated, or removed, and never invent entries that aren't in the snapshot below.",
		"",
		`Categories (${categories.length}):`,
		catSummary || "(none)",
		"",
		`Entries (${entries.length}):`,
		entrySummary || "(empty)",
	].join("\n");

	const loopMessages: ChatMessageInput[] = [
		{ role: "system", content: systemPrompt },
		...messages.slice(-14).map((m) => ({
			role: m.role,
			content: m.content,
		})),
	];

	const actionsApplied: string[] = [];
	let finalReply = "";
	let lastError: string | null = null;
	let usedModel = { providerId, modelId };

	// Build candidate list: requested model first, plus up to 2 healthy fallbacks
	const candidates: Array<{ providerId: string; modelId: string }> = [
		{ providerId, modelId },
	];
	try {
		const settings = db.getSettings();
		const blacklist = settings.blacklistedModels ?? [];
		const catalog = await listDesktopCatalog(
			keyStore,
			settings.paidModelsEnabled,
			false,
		);
		for (const m of catalog.models) {
			if (!m.enabled) continue;
			if (m.providerId === providerId && m.id === modelId) continue;
			if (isModelBlacklisted(blacklist, m.providerId, m.id)) continue;
			if (candidates.length >= 3) break;
			candidates.push({ providerId: m.providerId, modelId: m.id });
		}
	} catch {
		// keep requested model only
	}

	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), 45_000);
	try {
		for (const candidate of candidates) {
			if (ctrl.signal.aborted) break;
			let allowTools = candidate.providerId !== "opencode";
			let allowReasoningNone = candidate.providerId !== "opencode";
			let candidateMessages: ChatMessageInput[] = [...loopMessages];
			let candidateReply = "";
			let candidateFailed = false;

			for (let round = 0; round < 4; round++) {
				let roundText = "";
				let roundReasoning = "";
				let roundCalls: Array<{ id: string; name: string; arguments: string }> = [];
				let retrySameCandidate = false;
				let errorMessage: string | null = null;

				for await (const ev of streamDesktopChat(keyStore, candidate.providerId, {
					modelId: candidate.modelId,
					messages: candidateMessages,
					...(allowTools ? { tools: BRAIN_MANAGER_TOOLS } : {}),
					...(allowReasoningNone ? { reasoningEffort: "none" as const } : {}),
					temperature: 0.2,
					signal: ctrl.signal,
				})) {
					if (ev.type === "text-delta") {
						roundText += ev.text;
					} else if (ev.type === "reasoning-delta") {
						roundReasoning += ev.text;
					} else if (ev.type === "tool-calls") {
						roundCalls = ev.calls;
					} else if (ev.type === "error") {
						if ((allowTools || allowReasoningNone) && !roundText && ev.code === "provider_error") {
							if (allowReasoningNone) allowReasoningNone = false;
							else allowTools = false;
							retrySameCandidate = true;
							break;
						}
						errorMessage = ev.message;
					}
				}

				if (retrySameCandidate) continue;

				if (roundCalls.length > 0) {
					candidateMessages.push({
						role: "assistant",
						content: roundText,
						tool_calls: roundCalls.map((c) => ({
							id: c.id,
							type: "function",
							function: { name: c.name, arguments: c.arguments },
						})),
					});
					for (const tc of roundCalls) {
						const exec = executeBrainToolCall(db, tc.name, tc.arguments, actionsApplied);
						candidateMessages.push({
							role: "tool",
							tool_call_id: tc.id,
							content: exec.result,
						});
					}
					continue;
				}

				if (!roundText.trim() && roundReasoning.trim() && round < 3) {
					allowTools = false;
					allowReasoningNone = false;
					candidateMessages.push({
						role: "user",
						content:
							"Output ONLY the final concise response for the user now (no internal reasoning).",
					});
					continue;
				}

				candidateReply = roundText.trim();
				if (!candidateReply && errorMessage) {
					lastError = errorMessage;
					candidateFailed = true;
				}
				break;
			}

			if (candidateReply || actionsApplied.length > 0) {
				finalReply = candidateReply;
				usedModel = candidate;
				lastError = null;
				break;
			}
			if (candidateFailed) {
				continue;
			}
		}
		if (!finalReply && actionsApplied.length === 0 && lastError) {
			throw new Error(lastError);
		}
	} finally {
		clearTimeout(timer);
	}

	// Fallback parser for providers without native tool calling (e.g. OpenCode)
	const actionBlockMatch = finalReply.match(/```brain-actions\s*([\s\S]*?)```/i);
	if (actionBlockMatch?.[1]) {
		try {
			const parsed = JSON.parse(actionBlockMatch[1].trim()) as {
				deleteIds?: string[];
				upsertEntries?: Array<{
					categoryPath?: string;
					topicKey?: string;
					title?: string;
					content?: string;
					entryType?: BrainEntryType;
				}>;
			};
			if (Array.isArray(parsed.deleteIds) && parsed.deleteIds.length > 0) {
				executeBrainToolCall(
					db,
					"delete_brain_entries",
					JSON.stringify({ ids: parsed.deleteIds }),
					actionsApplied,
				);
			}
			for (const item of parsed.upsertEntries ?? []) {
				executeBrainToolCall(db, "upsert_brain_entry", JSON.stringify(item), actionsApplied);
			}
			finalReply = finalReply.replace(actionBlockMatch[0], "").trim();
		} catch {
			// Leave reply intact if JSON wasn't valid
		}
	}

	const changed = actionsApplied.length > 0;
	if (changed) {
		syncBrainToDisk(db, dataDir);
	}

	return {
		reply:
			finalReply ||
			(changed
				? `Done! Applied: ${actionsApplied.join(", ")}.`
				: "No response received from the selected model. Try switching models above."),
		actionsApplied,
		changed,
		usedModel,
	};
}
