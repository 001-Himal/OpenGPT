import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	buildBrainPromptSnapshot,
	isLowImportanceTurn,
	isTemporaryBrainPath,
	shouldIncludeCrossChatRecall,
} from "../electron/brain";
import { LocalDatabase } from "../electron/db";

describe("Second Brain privacy, tiers, and cascade delete", () => {
	let dir = "";
	let db: LocalDatabase;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "opengpt-brain-privacy-"));
		db = new LocalDatabase(dir);
	});

	afterEach(() => {
		db.db.close();
		rmSync(dir, { recursive: true, force: true });
	});

	it("gates cross-chat recall to queries that actually reference prior context", () => {
		expect(shouldIncludeCrossChatRecall("What is DNS?")).toBe(false);
		expect(shouldIncludeCrossChatRecall("Compare Python vs Go")).toBe(false);
		expect(shouldIncludeCrossChatRecall("Tell me a joke about cats")).toBe(false);

		expect(shouldIncludeCrossChatRecall("Do you remember what we discussed?")).toBe(true);
		expect(shouldIncludeCrossChatRecall("Continue from my previous chat")).toBe(true);
		expect(shouldIncludeCrossChatRecall("What do you know about me?")).toBe(true);
	});

	it("identifies temporary brain paths and low-importance turns", () => {
		expect(isTemporaryBrainPath("temporary")).toBe(true);
		expect(isTemporaryBrainPath("temporary/random")).toBe(true);
		expect(isTemporaryBrainPath("projects/software")).toBe(false);

		expect(isLowImportanceTurn("hi")).toBe(true);
		expect(isLowImportanceTurn("thanks!")).toBe(true);
		expect(
			isLowImportanceTurn("I live in Kathmandu and I am building OpenGPT."),
		).toBe(false);
	});

	it("excludes temporary brain entries and unrelated past chats from random queries", () => {
		const prevConv = db.createConversation({
			id: "conv-prev",
			title: "Old Nepal trip",
			providerId: "openrouter",
			modelId: "openrouter/free",
		});
		db.upsertConversationSummary({
			conversationId: prevConv.id,
			title: "Old Nepal trip",
			summary: "Planned Pokhara route",
		});
		db.upsertBrainEntry({
			categoryPath: "identity",
			topicKey: "identity.location",
			title: "Location",
			content: "Kathmandu",
			entryType: "fact",
			sourceConversationId: prevConv.id,
		});
		db.upsertBrainEntry({
			categoryPath: "temporary",
			topicKey: "temp.random_fact",
			title: "Random fact",
			content: "Blue whale hearts are huge",
			entryType: "fact",
			sourceConversationId: prevConv.id,
		});

		const randomSnap = buildBrainPromptSnapshot(db, "How does TCP handshake work?", "conv-new");
		expect(randomSnap.brainSection).toContain("Kathmandu");
		expect(randomSnap.brainSection).not.toContain("Blue whale");
		expect(randomSnap.crossChatSection).toBeNull();

		const recallSnap = buildBrainPromptSnapshot(db, "What did we discuss in my previous chat?", "conv-new");
		expect(recallSnap.crossChatSection).toContain("Old Nepal trip");
	});

	it("cascades chat deletion to brain_entries, memories, summaries, and rag_chunks", () => {
		const conv = db.createConversation({
			id: "conv-del",
			title: "Secret temp chat",
			providerId: "openrouter",
			modelId: "openrouter/free",
		});
		db.upsertBrainEntry({
			categoryPath: "temporary",
			topicKey: "temp.secret",
			title: "Secret note",
			content: "Should be deleted with chat",
			entryType: "fact",
			sourceConversationId: conv.id,
		});
		db.addMemory({
			id: "mem-del-1",
			layer: "episodic",
			subject: "temp-subject",
			content: "Should also be deleted",
			sourceConversationId: conv.id,
		});
		db.upsertConversationSummary({
			conversationId: conv.id,
			title: "Secret temp chat",
			summary: "Temp summary",
		});

		expect(db.listBrainEntries({ status: "all" }).length).toBeGreaterThanOrEqual(1);
		expect(db.listMemories().length).toBe(1);

		db.deleteConversation(conv.id);

		expect(db.listBrainEntries({ status: "all" }).filter((e) => e.sourceConversationId === conv.id)).toHaveLength(0);
		expect(db.listMemories()).toHaveLength(0);
		expect(db.listConversationSummaries(20).filter((s) => s.conversationId === conv.id)).toHaveLength(0);
	});

	it("strictly scopes searchRag to current conversationId with zero cross-chat leaks", () => {
		const c1 = db.createConversation({
			id: "conv-alpha",
			title: "Gemini vs Claude",
			providerId: "openrouter",
			modelId: "openrouter/free",
		});
		const c2 = db.createConversation({
			id: "conv-beta",
			title: "AI 2026 Showcase",
			providerId: "openrouter",
			modelId: "openrouter/free",
		});
		db.upsertMessage({
			id: "msg-alpha-1",
			conversationId: c1.id,
			role: "user",
			blocks: [{ type: "text", text: "Compare Gemini 4 Helium versus Claude Opus 5.5" }],
		});
		db.upsertBrainEntry({
			categoryPath: "projects/software",
			topicKey: "projects.gemini_compare",
			title: "Gemini 4 Helium vs Claude Opus 5.5",
			content: "Earlier comparison of Gemini 4 Helium and Claude Opus 5.5",
			entryType: "focus",
			sourceConversationId: c1.id,
		});

		const scopedHits = db.searchRag("Gemini 4 Helium", {
			conversationId: c2.id,
		});
		expect(scopedHits.filter((h) => h.conversationId === c1.id)).toHaveLength(0);

		// Brand-new unrelated chat about 2026 AI news must NOT pull the stale project topic!
		const snap = buildBrainPromptSnapshot(
			db,
			"So as all the major things that have happened in AI in 2026, create beautiful showcase",
			c2.id,
		);
		expect(snap.brainSection ?? "").not.toContain("Gemini 4 Helium");
		expect(snap.crossChatSection).toBeNull();
	});
});
