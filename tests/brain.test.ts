import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
	buildBrainPromptSnapshot,
	extractDeterministicBrainUpdates,
	syncBrainToDisk,
} from "../electron/brain";
import { LocalDatabase } from "../electron/db";

describe("Second Brain System (nested categories, contradictions, auto-prune, chat RAG)", () => {
	let dir: string;
	let db: LocalDatabase;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "himal-brain-test-"));
		db = new LocalDatabase(dir);
	});

	afterEach(() => {
		db.db.close();
		rmSync(dir, { recursive: true, force: true });
	});

	it("supports unlimited dynamic nested category paths and hierarchical disk sync", () => {
		const nested = db.ensureBrainCategoryPath("projects/software/cs/discrete-math-app");
		expect(nested.path).toBe("projects/software/cs/discrete-math-app");

		const allCats = db.listBrainCategories();
		expect(allCats.some((c) => c.path === "projects")).toBe(true);
		expect(allCats.some((c) => c.path === "projects/software")).toBe(true);
		expect(allCats.some((c) => c.path === "projects/software/cs")).toBe(true);

		db.upsertBrainEntry({
			categoryPath: "food/street-food",
			title: "Favorite Snack",
			content: "Momos with spicy chutney",
			entryType: "like",
		});

		const brainDir = syncBrainToDisk(db, dir);
		expect(existsSync(join(brainDir, "brain.json"))).toBe(true);
		expect(existsSync(join(brainDir, "projects", "software.md"))).toBe(true);
		expect(existsSync(join(brainDir, "food", "street-food.md"))).toBe(true);
		const md = readFileSync(join(brainDir, "food", "street-food.md"), "utf8");
		expect(md).toContain("Momos with spicy chutney");
	});

	it("resolves contradicting decisions temporally and auto-prunes history beyond 3 revisions", () => {
		const updates = [
			"December 16",
			"December 18",
			"December 20",
			"December 22",
			"January 5",
		];

		for (let i = 0; i < updates.length; i++) {
			db.upsertBrainEntry({
				categoryPath: "decisions",
				topicKey: "exam.mth401.date",
				title: "MTH401 Exam Date",
				content: updates[i]!,
				entryType: "decision",
				timestampMs: 1_790_000_000_000 + i * 60_000,
			});
		}

		const active = db.listBrainEntries({ categoryPathPrefix: "decisions", status: "active" });
		const all = db.listBrainEntries({ categoryPathPrefix: "decisions", status: "all" });

		expect(active).toHaveLength(1);
		expect(active[0]?.content).toBe("January 5");
		expect(active[0]?.eventDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		expect(active[0]?.eventTime).toMatch(/^\d{2}:\d{2}$/);
		// Kept active + at most 2 superseded = 3 total revisions
		expect(all).toHaveLength(3);
	});

	it("extracts identity/languages/food/decisions deterministically and recalls prior chats via Hybrid RAG", () => {
		const conv1 = db.createConversation({
			id: "conv-old",
			title: "Study & Bio",
			providerId: "openrouter",
			modelId: "openrouter/free",
		});

		db.upsertMessage({
			id: "m1",
			conversationId: conv1.id,
			role: "user",
			blocks: [{ type: "text", text: "I live in Jalandhar and I speak English and Hindi." }],
		});
		db.upsertMessage({
			id: "m2",
			conversationId: conv1.id,
			role: "assistant",
			blocks: [{ type: "text", text: "Noted! Let's prepare your MTH401 CRT revision." }],
		});
		db.upsertConversationSummary({
			conversationId: conv1.id,
			title: "Study & Bio",
			summary: "User lives in Jalandhar, speaks English and Hindi, studying MTH401.",
		});

		const extracted = extractDeterministicBrainUpdates(
			"I live in Jalandhar. My DOB is 2004-05-12. I speak English and Hindi. My favorite food is Masala Dosa. I decided to use Electron SQLite.",
		);
		expect(extracted.length).toBeGreaterThanOrEqual(4);
		for (const item of extracted) {
			db.upsertBrainEntry({ ...item, sourceConversationId: conv1.id });
		}

		const snap = buildBrainPromptSnapshot(db, "Jalandhar Masala Dosa CRT", "conv-new");
		expect(snap.brainSection).toContain("Jalandhar");
		expect(snap.brainSection).toContain("Masala Dosa");
		// Unrelated/standalone query should NOT dump previous chat summaries
		expect(snap.crossChatSection).toBeNull();

		// Explicit recall query SHOULD include previous chat summaries & RAG
		const recallSnap = buildBrainPromptSnapshot(
			db,
			"What did we discuss in my previous chat about CRT?",
			"conv-new",
		);
		expect(recallSnap.crossChatSection).toContain("Study & Bio");
	});
});
