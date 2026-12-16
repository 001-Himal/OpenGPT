import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
	chunkDocumentText,
	computeLocalEmbedding,
	cosineSimilarity,
	isModelBlacklisted,
	LocalDatabase,
} from "../electron/db";

describe("LocalDatabase (node:sqlite + FTS5)", () => {
	let dir: string;
	let db: LocalDatabase;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "himal-db-test-"));
		db = new LocalDatabase(dir);
	});

	afterEach(() => {
		db.db.close();
		rmSync(dir, { recursive: true, force: true });
	});

	it("persists projects, conversations, messages, FTS5 search, export/import, and wipe", () => {
		const proj = db.upsertProject({
			id: "proj-1",
			name: "Exam Prep",
			instructions: "Be concise",
		});
		expect(proj.name).toBe("Exam Prep");

		const conv = db.createConversation({
			id: "conv-1",
			title: "MTH401 CRT",
			projectId: proj.id,
			providerId: "opencode",
			modelId: "opencode/deepseek-v4.1-flash-free",
		});
		expect(conv.pinned).toBe(false);

		db.upsertMessage({
			id: "msg-1",
			conversationId: conv.id,
			role: "user",
			blocks: [{ type: "text", text: "Explain Chinese Remainder Theorem" }],
		});

		const msgs = db.listMessages(conv.id);
		expect(msgs).toHaveLength(1);
		expect(db.getConversation(conv.id)?.messageCount).toBe(1);

		const hits = db.searchConversations("Remainder");
		expect(hits).toHaveLength(1);
		expect(hits[0]?.conversationId).toBe(conv.id);

		const exported = db.exportAll();
		expect(exported.data.conversations).toHaveLength(1);
		expect(exported.data.messages).toHaveLength(1);

		db.wipeAll();
		expect(db.listConversations()).toHaveLength(0);

		const res = db.importBundle(exported);
		expect(res.imported).toBe(3);
		expect(db.listConversations()).toHaveLength(1);
		expect(db.listMessages(conv.id)).toHaveLength(1);
	});

	it("supports unlimited project files, FTS5 RAG chunk search, and memory recall", () => {
		const proj = db.upsertProject({ id: "proj-rag", name: "Discrete Math" });

		// Add >12 files to prove no 10-file ChatGPT limit exists
		for (let i = 1; i <= 14; i++) {
			db.addProjectFile({
				id: `pf-${i}`,
				projectId: proj.id,
				name: `unit-${i}.pdf`,
				mimeType: "application/pdf",
				sizeBytes: 1024 * i,
				kind: "document",
				storagePath: `/tmp/unit-${i}.pdf`,
				extractedText:
					i === 14
						? "Chinese Remainder Theorem requires pairwise coprime moduli to compute unique solution modulo M."
						: `Lecture ${i} covers graph theory and spanning trees.`,
			});
		}

		expect(db.listProjectFiles(proj.id)).toHaveLength(14);
		expect(chunkDocumentText("A".repeat(2500), 1000, 150).length).toBeGreaterThanOrEqual(3);

		const hits = db.searchRag("coprime moduli", { projectId: proj.id, limit: 5 });
		expect(hits.length).toBeGreaterThanOrEqual(1);
		expect(hits[0]?.title).toBe("unit-14.pdf");

		db.addMemory({
			id: "mem-1",
			layer: "profile",
			subject: "Exam",
			content: "MTH401 exam covers CRT and Fermat Little Theorem",
		});
		const recall = db.searchPastConversationsAndMemories("Fermat");
		expect(recall.some((r) => r.kind === "memory" && r.title === "Exam")).toBe(true);

		db.deleteProjectFile("pf-14");
		expect(db.listProjectFiles(proj.id)).toHaveLength(13);

		const v1 = computeLocalEmbedding("modular arithmetic congruences");
		const v2 = computeLocalEmbedding("modular congruence equation");
		const v3 = computeLocalEmbedding("cooking pasta recipe");
		expect(cosineSimilarity(v1, v2)).toBeGreaterThan(cosineSimilarity(v1, v3));
	});

	it("persists blacklistedModels and autoSwitchTimeoutSec settings", () => {
		const initial = db.getSettings();
		expect(initial.blacklistedModels).toEqual([]);
		expect(initial.autoSwitchTimeoutSec).toBe(10);

		const updated = db.saveSettings({
			blacklistedModels: ["openrouter:bad/model:free", "nvidia/nemotron:free"],
			autoSwitchTimeoutSec: 5,
		});
		expect(updated.blacklistedModels).toEqual([
			"openrouter:bad/model:free",
			"nvidia/nemotron:free",
		]);
		expect(updated.autoSwitchTimeoutSec).toBe(5);
		expect(
			isModelBlacklisted(updated.blacklistedModels, "openrouter", "bad/model:free"),
		).toBe(true);
		expect(
			isModelBlacklisted(updated.blacklistedModels, "openrouter", "nvidia/nemotron:free"),
		).toBe(true);
		expect(
			isModelBlacklisted(updated.blacklistedModels, "openrouter", "google/gemma-4-31b-it:free"),
		).toBe(false);
	});
});
