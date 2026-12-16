import { describe, expect, it } from "vitest";

import {
	buildExportBundle,
	conversationToMarkdown,
	ExportImportError,
	importedCount,
	parseChatGPTExport,
	parseExportBundle,
} from "../src/lib/data/export-import";
import type {
	Conversation as ClientConversation,
	Message as ClientMessage,
	Project as ClientProject,
	Settings as ClientSettings,
} from "../src/types/index";

const T0 = 1_700_000_000_000;
const EXPORTED_AT = "2024-01-15T10:30:00.000Z";

function makeConversation(
	overrides: Partial<ClientConversation> = {},
): ClientConversation {
	return {
		id: "conv-1",
		userId: "user-1",
		title: "My Title",
		projectId: "proj-1",
		providerId: "openrouter",
		modelId: "meta-llama/llama-3.3-70b-instruct:free",
		systemInstruction: null,
		archivedAt: null,
		pinned: false,
		messageCount: 2,
		lastMessageAt: T0 + 2000,
		version: 1,
		createdAt: T0,
		updatedAt: T0 + 2000,
		deletedAt: null,
		...overrides,
	};
}

function makeMessage(overrides: Partial<ClientMessage> = {}): ClientMessage {
	return {
		id: "msg-1",
		userId: "user-1",
		conversationId: "conv-1",
		role: "user",
		blocks: [{ type: "text", text: "hello there" }],
		modelUsed: null,
		usage: null,
		editedFromId: null,
		attachments: null,
		version: 1,
		createdAt: T0 + 1000,
		updatedAt: T0 + 1000,
		deletedAt: null,
		...overrides,
	};
}

function makeProject(overrides: Partial<ClientProject> = {}): ClientProject {
	return {
		id: "proj-1",
		userId: "user-1",
		name: "Himal",
		description: null,
		instructions: null,
		icon: null,
		color: null,
		version: 1,
		createdAt: T0,
		updatedAt: T0,
		deletedAt: null,
		...overrides,
	};
}

function makeSettings(overrides: Partial<ClientSettings> = {}): ClientSettings {
	return {
		id: "user-1",
		theme: "dark",
		customInstructions: null,
		enterToSend: true,
		defaultProviderId: null,
		defaultModelId: null,
		paidModelsEnabled: false,
		version: 1,
		createdAt: T0,
		updatedAt: T0,
		deletedAt: null,
		...overrides,
	};
}

function sampleData() {
	return {
		conversations: [makeConversation()],
		messages: [makeMessage()],
		projects: [makeProject()],
		memories: [{ id: "mem-1", kind: "preference", content: "likes tea" }],
		attachments: [{ id: "att-1", name: "note.txt", sizeBytes: 12 }],
		settings: makeSettings(),
	};
}

describe("export/import bundle (lib/data/export-import)", () => {
	it("build -> parse round-trip equality (sample rows)", () => {
		const bundle = buildExportBundle(sampleData(), EXPORTED_AT);
		expect(bundle.version).toBe(1);
		expect(bundle.exportedAt).toBe(EXPORTED_AT);

		// Direct parse and JSON round-trip both preserve every row.
		expect(parseExportBundle(bundle)).toEqual(bundle);
		const jsonRoundTrip = JSON.parse(JSON.stringify(bundle)) as unknown;
		expect(parseExportBundle(jsonRoundTrip)).toEqual(bundle);
	});

	it("build fills empty arrays / null settings when omitted", () => {
		const bundle = buildExportBundle({ conversations: [makeConversation()] });
		expect(bundle.data.messages).toEqual([]);
		expect(bundle.data.projects).toEqual([]);
		expect(bundle.data.memories).toEqual([]);
		expect(bundle.data.attachments).toEqual([]);
		expect(bundle.data.settings).toBeNull();
		expect(typeof bundle.exportedAt).toBe("string");
		expect(bundle.exportedAt.length).toBeGreaterThan(0);
	});

	it("importedCount counts conversations+messages+projects only", () => {
		const bundle = buildExportBundle(sampleData(), EXPORTED_AT);
		// 1 conversation + 1 message + 1 project; settings upsert and the
		// loose memories/attachments arrays are not counted as imported.
		expect(importedCount(bundle)).toBe(3);
	});

	it("corrupt inputs throw ExportImportError (null, wrong version, missing arrays, bad role)", () => {
		const good = buildExportBundle(sampleData(), EXPORTED_AT);

		expect(() => parseExportBundle(null)).toThrow(ExportImportError);
		expect(() => parseExportBundle(undefined)).toThrow(ExportImportError);
		expect(() => parseExportBundle("not a bundle")).toThrow(ExportImportError);

		expect(() =>
			parseExportBundle({ ...good, version: 2 }),
		).toThrow(ExportImportError);

		const missingMessages = {
			...good,
			data: { ...good.data },
		} as Record<string, unknown>;
		delete (missingMessages.data as Record<string, unknown>).messages;
		expect(() => parseExportBundle(missingMessages)).toThrow(
			ExportImportError,
		);

		const badRole = JSON.parse(JSON.stringify(good)) as {
			data: { messages: Record<string, unknown>[] };
		};
		badRole.data.messages[0]!.role = "bogus";
		expect(() => parseExportBundle(badRole)).toThrow(ExportImportError);

		// Error carries a string message.
		try {
			parseExportBundle(null);
			expect.unreachable("parseExportBundle(null) should throw");
		} catch (error) {
			expect(error).toBeInstanceOf(ExportImportError);
			expect((error as Error).message).toBeTypeOf("string");
			expect((error as Error).message.length).toBeGreaterThan(0);
		}
	});

	it("markdown contains title, meta line, role headers, code fence and table pipes", () => {
		const conv = makeConversation();
		const messages: ClientMessage[] = [
			makeMessage({
				id: "msg-1",
				role: "user",
				blocks: [{ type: "text", text: "hello there" }],
				createdAt: T0 + 1000,
				updatedAt: T0 + 1000,
			}),
			makeMessage({
				id: "msg-2",
				role: "assistant",
				blocks: [
					{ type: "code", language: "ts", code: "const x = 1;" },
					{
						type: "table",
						columns: ["A", "B"],
						rows: [["1", "2"]],
					},
				],
				createdAt: T0 + 2000,
				updatedAt: T0 + 2000,
			}),
		];

		const md = conversationToMarkdown(conv, messages);
		expect(md).toContain("# My Title");
		// Meta line carries id, created ISO and model.
		expect(md).toContain("conv-1");
		expect(md).toContain(new Date(T0).toISOString());
		expect(md).toContain("meta-llama/llama-3.3-70b-instruct:free");
		// Per-message role + ISO time headers.
		expect(md).toContain(`## user · ${new Date(T0 + 1000).toISOString()}`);
		expect(md).toContain(
			`## assistant · ${new Date(T0 + 2000).toISOString()}`,
		);
		expect(md).toContain("hello there");
		expect(md).toContain("```ts\nconst x = 1;\n```");
		expect(md).toContain("| A | B |");
		expect(md).toContain("| 1 | 2 |");
	});

	it("parseChatGPTExport converts ChatGPT conversations.json into valid v1 bundle", () => {
		const raw = [
			{
				id: "chatgpt-conv-1",
				title: "Unit VI Study",
				create_time: 1700000000,
				update_time: 1700000010,
				mapping: {
					n1: {
						id: "n1",
						message: {
							id: "m1",
							author: { role: "user" },
							create_time: 1700000001,
							content: { parts: ["Explain CRT"] },
						},
					},
					n2: {
						id: "n2",
						message: {
							id: "m2",
							author: { role: "assistant" },
							create_time: 1700000005,
							content: { parts: ["Chinese Remainder Theorem states..."] },
						},
					},
				},
			},
		];
		const bundle = parseChatGPTExport(raw);
		expect(bundle.version).toBe(1);
		expect(bundle.data.conversations).toHaveLength(1);
		expect(bundle.data.conversations[0]?.title).toBe("Unit VI Study");
		expect(bundle.data.messages).toHaveLength(2);
		expect(bundle.data.messages[0]?.role).toBe("user");
		expect(bundle.data.messages[1]?.role).toBe("assistant");
	});
});
