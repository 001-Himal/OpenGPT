import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { LocalDatabase } from "../electron/db";
import { decodeHtmlEntities, parseExaMcpPayload } from "../electron/search";
import { evaluateMathExpression, executeDesktopTool } from "../electron/tools";

const dirs: string[] = [];

const dbs: LocalDatabase[] = [];

function makeDb() {
	const dir = mkdtempSync(join(tmpdir(), "himal-tools-test-"));
	dirs.push(dir);
	const db = new LocalDatabase(dir);
	dbs.push(db);
	return db;
}

afterEach(() => {
	while (dbs.length > 0) {
		try {
			dbs.pop()!.db.close();
		} catch {
			// ignore
		}
	}
	while (dirs.length > 0) {
		rmSync(dirs.pop()!, { recursive: true, force: true });
	}
});

describe("evaluateMathExpression & executeDesktopTool", () => {
	it("evaluates arithmetic, powers, mod, and gcd accurately", () => {
		expect(evaluateMathExpression("(2*35*2 + 3*21*1 + 2*15*1) % 105")).toBe(23);
		expect(evaluateMathExpression("gcd(48, 18) + pow(2, 5)")).toBe(38);
		expect(evaluateMathExpression("mod(-1, 5)")).toBe(4);
		expect(() => evaluateMathExpression("process.exit(1)")).toThrow();
	});

	it("executes calculate and save_memory tools against SQLite (including temporary chats)", async () => {
		const db = makeDb();
		const calcRes = await executeDesktopTool(
			"calculate",
			JSON.stringify({ expression: "17 * 13" }),
			{ db, conversationId: "temp-chat-not-in-db" },
		);
		expect(calcRes.summary).toContain("221");
		expect(JSON.parse(calcRes.resultJson).result).toBe(221);

		const memRes = await executeDesktopTool(
			"save_memory",
			JSON.stringify({
				subject: "Exam",
				content: "MTH401 Discrete Math exam tomorrow",
				layer: "episodic",
			}),
			{ db, conversationId: "temp-chat-not-in-db" },
		);
		expect(JSON.parse(memRes.resultJson).ok).toBe(true);
		expect(db.listMemories()[0]?.subject).toBe("Exam");
	});

	it("blocks localhost/private SSRF targets in fetch_webpage", async () => {
		const db = makeDb();
		const blocked = await executeDesktopTool(
			"fetch_webpage",
			JSON.stringify({ url: "http://127.0.0.1:49374/api/info" }),
			{ db, conversationId: "c1" },
		);
		expect(JSON.parse(blocked.resultJson).error).toContain("blocked");
	});

	it("parses Exa MCP search payloads and decodes HTML entities cleanly", () => {
		const sampleSse =
			'event: message\ndata: {"result":{"content":[{"type":"text","text":"Title: CRT &amp; Modular Math\\nURL: https://example.com/crt\\nPublished: 2026-01-01\\nHighlights:\\nChinese Remainder Theorem &#39;step-by-step&#39;\\n---\\nTitle: Graph Theory\\nURL: https://example.org/graphs\\nText:\\nPlanar graphs summary"}]}}\n';
		const parsed = parseExaMcpPayload(sampleSse);
		expect(parsed).toHaveLength(2);
		expect(parsed[0]).toMatchObject({
			title: "CRT &amp; Modular Math",
			url: "https://example.com/crt",
			published: "2026-01-01",
			source: "example.com",
		});
		expect(decodeHtmlEntities("A &amp; B &#39;C&#39; &quot;D&quot;")).toBe(
			"A & B 'C' \"D\"",
		);
	});

	it("runs isolated JavaScript in run_code without process/fs access", async () => {
		const db = makeDb();
		const ok = await executeDesktopTool(
			"run_code",
			JSON.stringify({ code: "const sum = [1, 2, 3, 4].reduce((a, b) => a + b, 0); console.log('sum=' + sum); sum;" }),
			{ db, conversationId: "c1" },
		);
		const parsedOk = JSON.parse(ok.resultJson);
		expect(parsedOk.stdout).toBe("sum=10");
		expect(parsedOk.result).toBe(10);

		const unsafe = await executeDesktopTool(
			"run_code",
			JSON.stringify({ code: "typeof process === 'undefined' && typeof require === 'undefined'" }),
			{ db, conversationId: "c1" },
		);
		expect(JSON.parse(unsafe.resultJson).result).toBe(true);
	});
});
